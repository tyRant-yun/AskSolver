"""Single-shape resident execution using Riverline's hash-pinned CUDA research code."""
from array import array
import ctypes as C
from math import fsum, isfinite
from time import perf_counter as now
import sys
from game import CFG, SEATS, WIDTHS, normalize, require

MIB = 1 << 20


def address(buffer):
    return buffer.buffer_info()[0]


def bind(game):
    # No download and no generated source. Only import after verify_inputs.
    sys.path.insert(0, str(game.src/"benchmarks"))
    global gpu, ScheduledStream, U, I, Q, F, Z, P, call
    import gpu_river_cfr_plus as gpu
    from gpu_river_graph import ScheduledStream
    from gpu_river_resident import U, I, Q, F, Z, P, call
    require(gpu.ROOT == game.src.resolve(), "wrong CUDA module root")


class Shape:
    def __init__(self, game, chance):
        self.chance = chance
        self.pot = 2000 + 2*game.chances[chance][-1]
        self.stack = (20000-self.pot)//2
        root = game.nodes[chance]["actions"][0]["child"]
        self.actor, self.edges, self.leaves = {}, {}, {}
        dummy = {}

        def walk(i):
            key = i-root
            node = game.nodes[i]
            if node["kind"] == "terminal":
                self.leaves[key] = (node["folder"],node["payoutCbb"])
                return
            s = self.actor[key] = node["actor"]
            edges = self.edges[key] = [(a["child"]-root, None) for a in node["actions"]]
            dummy[key] = [[1/len(edges)]*len(edges)]*WIDTHS[s]
            for j,_ in edges:
                walk(j+root)
        walk(root)
        self.packed = gpu.pack(self.actor,self.edges,dummy,self.leaves)
        levels,_,slots,slot,buffer,base = self.packed
        self.sizes = list(map(len,buffer))
        self.count = len(slots)
        require(set(slots)==set(range(self.count)), "non-contiguous subtree")
        self.meta,self.kids = array("i"),array("i")
        for i in range(self.count):
            if i in self.leaves:
                folder, value = self.leaves[i]
                self.meta.extend((-1,-1 if folder is None else folder,0,int(2*value)))
            else:
                self.meta.extend((self.actor[i],len(self.edges[i]),len(self.kids),base[i,0]))
                self.kids.extend(j for j,_ in self.edges[i])
        for a in game.nodes[chance]["actions"]:
            start = a["child"]
            for i in range(self.count):
                node = game.nodes[start+i]
                if i in self.leaves:
                    require((node["folder"],node["payoutCbb"])==self.leaves[i],"leaf drift")
                else:
                    require(node["actor"]==self.actor[i] and
                            [(b["child"]-start,None) for b in node["actions"]]==self.edges[i],
                            "action drift")

    def archived(self, game, stream, start):
        # Read only the two local action-major slices. Preserve raw sums for FP64.
        raw = [array("f",[0])*count for count in self.sizes]
        mix = [array("f",[0])*count for count in self.sizes]
        for i,s in self.actor.items():
            node = game.nodes[start+i]
            k = len(node["actions"])
            stride = WIDTHS[s]
            offset = self.packed[-1][i,0]
            stream.seek(node["strategyOffsetBytes"])
            data = array("f",stream.read(k*stride*4))
            rows = normalize(data,stride,k)
            raw[s][offset:offset+len(data)] = data
            for a,row in enumerate(rows):
                pos = offset+a*stride
                mix[s][pos:pos+stride] = array("f",row)
        return raw,mix


class Audit:
    def __init__(self, path):
        self.lib = C.CDLL(str(path.resolve()))
        self.lib.evaluate.argtypes = [C.c_int]*6+[C.c_void_p]*11+[C.c_int]
        self.lib.evaluate.restype = C.c_int

    def run(self, shape, masks, ranks, weights, banks, direct=False):
        ev,br = [],[]
        require(list(map(len,banks))==shape.sizes, "truncated table")
        for s in SEATS:
            v = 1-s
            n = len(masks[s])
            a,b = array("d",[0])*n, array("d",[0])*n
            opp = array("d",weights[v])
            ret = self.lib.evaluate(shape.count,*shape.sizes,s,n,len(opp),
                                    *map(address,[masks[s],masks[v],ranks[s],ranks[v],shape.meta,
                                                  shape.kids,*banks,opp,a,b]),int(direct))
            require(ret==0, f"oracle returned {ret}")
            require(all(isfinite(x) and y+1e-8>=x for x,y in zip(a,b,strict=True)), "invalid BR")
            ev.append(a)
            br.append(b)
        return ev,br


def delta(left,right,compat):
    # Maximum absolute conditional bb error, excluding unreachable pairs.
    return max(abs(a-b)/c/100 for x,y in zip(left,right,strict=True)
               for s in SEATS for a,b,c in zip(x[s],y[s],compat[s],strict=True) if c>0)


class Resident:
    """Replay and training share topology only. Each new solve resets all banks."""
    def __init__(self, shape, game):
        self.shape = shape
        self.d = gpu.BudgetedDriver()
        self.schedules = []
        try:
            self.setup(game)
        except BaseException:
            self.close()
            raise

    def setup(self, game):
        d,sh = self.d,self.shape
        d.budget = min(d.budget,CFG["device_limit_mib"]*MIB)
        require(d.free_at_start>2*1024*MIB and d.budget<=64*MIB, "insufficient GPU headroom")
        walk = d.module(game.src/"cuda/resident-river-traverse.ptx")
        train = d.module(game.src/"cuda/resident-river-cfr-plus.ptx")
        term = d.module(game.src/"benchmarks/hu_3bet_terminal_batch.ptx")
        kernels = {k:d.function(walk,k) for k in ("propagate","terminal_values","reduce_level")}
        kernels["audit_terminal_batch"] = d.function(term,"audit_terminal_batch")
        gm = [d.upload(Q,m) for m in game.masks]
        self.ranks = [d.zeros(n) for n in WIDTHS]
        self.probs, self.regret, self.avg = [[d.zeros(n) for n in sh.sizes] for _ in range(3)]
        empty = [[0.]*n for n in WIDTHS]
        plans = [gpu.plan(d,kernels,s,game.masks,None,empty,sh.actor,sh.edges,sh.leaves,
                          sh.packed,gm,self.ranks,self.probs) for s in SEATS]
        self.counter = d.zeros(1)
        self.train = [d.invocation(d.function(train,"tick_round"),1,1,self.counter)]
        self.replay, self.match = [],[]
        self.roots = []
        levels,_,slots,slot,_,base = sh.packed
        for s in SEATS:
            n,v = WIDTHS[s],WIDTHS[1-s]
            jobs,(reach,ev,br) = plans[s]
            self.roots.append([Q(p.value+4*slot[0]*w) for p,w in ((reach,v),(ev,n),(br,n))])
            self.replay.extend(jobs)
            own = d.zeros(len(slots)*n)
            d.write(F,Q(own.value+4*slot[0]*n),[1.]*n)
            forward = [d.invocation(fn,n,y,own,*args[1:]) for fn,_,y,args,_ in plans[1-s][0][:len(levels)]]
            rows,child = gpu.bank_layout(sh.actor,sh.edges,WIDTHS,slot,base,s)
            info,children = d.upload(U,rows),d.upload(U,child)
            m = d.invocation(d.function(train,"match_regret"),n,len(rows)//4,
                             self.regret[s],self.probs[s],info,U(n))
            update = d.invocation(d.function(train,"update_cfr_plus_counter"),n,len(rows)//4,
                                  self.regret[s],self.avg[s],self.probs[s],ev,own,info,children,
                                  U(n),self.counter,U(0))
            self.match.append(m)
            self.train.extend([*jobs,*forward,update,m])
        d.sync()
        for sequence,count in [(self.replay,1),(self.train,20)]:
            sched = ScheduledStream()
            self.schedules.append(sched)
            sched.capture(sequence,count)
        self.sample()

    def sample(self):
        free,total = Z(),Z()
        call("cuMemGetInfo_v2",[C.POINTER(Z),C.POINTER(Z)],C.byref(free),C.byref(total))
        self.sampled = max(getattr(self,"sampled",0), self.d.free_at_start-free.value)
        require(free.value>1024*MIB and self.sampled<1024*MIB, "device usage changed unexpectedly")

    def put(self,ptr,buf):
        size = len(buf)*buf.itemsize
        call("cuMemcpyHtoD_v2",[Q,P,Z],ptr,P(address(buf)),size)
        self.d.bytes["upload"] += size

    def get(self,ptr,n):
        buf = array("f",[0])*n
        call("cuMemcpyDtoH_v2",[P,Q,Z],P(address(buf)),ptr,4*n)
        self.d.bytes["diagnostic_readback"] += 4*n
        return buf

    def set_ranges(self,ranks,weights):
        self.scale = [fsum(z) for z in weights]
        for s in SEATS:
            self.put(self.ranks[s],ranks[s])
            self.put(self.roots[1-s][0],array("f",(a/self.scale[s] for a in weights[s])))

    def frozen(self,policy,ranks,reps):
        if policy is None:
            # Materialize the average after a short refresh, never last-iterate regrets.
            for s,(fn,_,y,args,_) in enumerate(self.match):
                self.d.launch(self.d.invocation(fn,WIDTHS[s],y,self.avg[s],*args[1:]))
            self.d.sync()
        else:
            for s in SEATS:
                self.put(self.probs[s],policy[s])
        times=[]
        for _ in range(reps):
            start=now()
            self.schedules[0].submit(self.replay,1,1)
            times.append(now()-start)
        result=[]
        for k in (1,2):
            pair=[]
            for s in SEATS:
                vec=self.get(self.roots[s][k],WIDTHS[s])
                pair.append(array("d",(a*self.scale[1-s] if r else 0.
                                      for a,r in zip(vec,ranks[s],strict=True))))
            result.append(pair)
        return result,times

    def reset(self,prior=None):
        call("cuMemsetD32_v2",[Q,U,Z],self.counter,0,1)
        for s,n in enumerate(self.shape.sizes):
            call("cuMemsetD32_v2",[Q,U,Z],self.avg[s],0,n)
            if prior is None:
                call("cuMemsetD32_v2",[Q,U,Z],self.regret[s],0,n)
            else:
                z = self.shape.pot*CFG["seed_regret_pot"]
                self.put(self.regret[s],array("f",(v*z for v in prior[s])))
            self.d.launch(self.match[s])
        self.d.sync()

    def advance(self,rounds):
        start=now()
        self.schedules[1].submit(self.train,rounds,20)
        elapsed=now()-start
        result=[self.get(ptr,n) for ptr,n in zip(self.avg,self.shape.sizes,strict=True)]
        return result,elapsed

    def close(self):
        try:
            for stream in self.schedules:
                stream.close()
        finally:
            self.d.close()
