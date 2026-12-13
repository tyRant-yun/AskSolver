"""Cold, CPU-only study reader. Every accessed bank is verified before interpretation."""
from core import *
import ctypes as C
from itertools import combinations
from time import perf_counter as now
from functools import lru_cache

F=C.c_float
P=C.c_void_p
I=C.c_int
def ptr(x):return x.buffer_info()[0] if x else None
def f(x):return F(x).value
def div(a,b):return f(a/b) if b>0 else None
def mul(a,b):return f(a*b)
def sum32(seq):
    s=c=0.
    for x in seq:
        y=f(x-c)
        u=f(s+y)
        c=f(f(u-s)-y)
        s=u
    return s

def library(root):
    lib=C.CDLL(str((root/'frozen.dll').resolve()))
    lib.read_node.argtypes=[I,I,P,P,P,P,I,I,P,P,P,P,I,P,I,C.c_uint64,P,P,P]
    lib.finish.argtypes=[I,I,I,I,P]
    lib.finish.restype=None
    lib.convert.argtypes=[I,P,P]
    lib.scan.argtypes=[I,P,P,P,P,P,P,P]
    return lib


def read(folder,name,spec,kind):
    size,sha256=spec
    p=folder/name
    check(p.stat().st_size==size,'bad length '+name)
    z=arr(kind,[])
    with p.open('rb') as fp:z.fromfile(fp,size//z.itemsize)
    check(digest(z)==sha256,'bad digest '+name)
    return z


def combo(m):
    return DECK[(m&-m).bit_length()-1]+DECK[m.bit_length()-1]


def label(n,a):
    if a<=0:return {0:'Check',-1:'Call',-2:'Fold'}[a]
    return ('Bet' if n.edges[0][0]==0 else 'Raise')+'('+str(a)+')'


def steps(path):
    return [dict(kind='action',index=x) if type(x) is int else dict(kind='deal',card=x) for x in path]


def open_case(root,name):
    return Study(root/name/'study',json.loads((root/name/'pin.json').read_bytes())['sha256'],root)


class Study:
    def __init__(self,folder,pin,root):
        self.folder=Path(folder)
        self.lib=library(root)
        data=(self.folder/'manifest.json').read_bytes()
        check(digest(data)==pin,'untrusted manifest')
        m=self.m=json.loads(data)
        self.pin=pin
        check(m['format']==SCHEMA and m['outcome']=='complete' and m['game']==GAME and
              m['layout']=='turn-bank-river-first/1' and m['prefix']=='f32le' and
              m['river'] in ('f32le','f16le') and m['rank']==[5277888,RANK] and
              m['inputSha256']==shape.LOCK['fo10-stream-04/open10.frame'],'identity')
        self.half=m['river']=='f16le'
        t=self.t=Tree('120','120',self.half)
        self.nodes=t.trunk+t.group
        check(m['treeSha256']==info(t) and t.nodes==m['nodes'],'topology')
        self.masks=arr('Q',[])
        self.weights=arr('f',[])
        ranges=read(folder,'ranges.bin',m['ranges'],'B')
        check(len(ranges)==12*sum(WIDTH),'range size')
        pos=0
        for h in WIDTH:
            self.masks.frombytes(ranges[pos:pos+8*h])
            self.weights.frombytes(ranges[pos+8*h:pos+12*h])
            pos+=12*h
        self.sides=[self.masks[:671],self.masks[671:]]
        self.names=[list(map(combo,x)) for x in self.sides]
        self.rank=read(folder,'rank.bin',m['rank'],'I')
        self.meta,self.kids=arr('i',[]),arr('i',[])
        for n in self.nodes:
            self.meta.extend((dict(d=n.seat,f=-1,s=-2,c=-3)[n.kind],n.card+1,n.amount,len(n.edges),
                              len(self.kids),n.seat if n.kind=='f' else n.offset))
            self.kids.extend(j for _,j in n.edges)
        self.pairs={a:i for i,a in enumerate(combinations(CARDS,2))}
        check(len(m['banks'])==50 and m['banks'][0][0]==4*t.units[0],'bank count')
        self.top=read(folder,'0.bin',m['banks'][0],'f')
        self.last=None
        self.cache={}
        self.read_bytes=len(data)+len(ranges)+len(self.rank)*4+len(self.top)*4
        self.wide=None

    def bank(self,g):
        if self.last and self.last[0]==g:return self.last[1:]
        self.last=None
        c=CARDS[g-1]
        rs=[r for r in CARDS if r!=c]
        dead=arr('Q',[1<<c]+[(1<<c)|(1<<r) for r in rs])
        pairs=arr('i',[self.pairs[tuple(sorted((c,r)))] for r in rs])
        # Each valid turn hand survives 46 distinct river cards.
        live=[sum(not (x&dead[0]) for x in h) for h in self.sides]
        cut=sum(a*b//48*46 for a,b in zip(self.t.river_width,live))
        size=cut+sum(a*b for a,b in zip(self.t.turn_width,live))
        if not self.half:cut=0
        check(self.m['banks'][g][0]==4*size-2*cut and cut%2==0,'bank layout')
        raw=read(self.folder,f'{g}.bin',self.m['banks'][g],'I')
        self.read_bytes+=4*len(raw)
        self.last=(g,raw,size,cut,dead,pairs)
        return self.last[1:]

    def query(self,path):
        mark=tuple(path)
        if mark in self.cache:return self.cache[mark]
        g,i,board,invested=resolve(self.t,path)
        n=self.nodes[i]
        actor=n.seat if n.kind=='d' else None
        moves=[label(n,a) for a,_ in n.edges] if n.kind=='d' else []
        route=arr('i',[])
        for j,x in enumerate(path):
            if type(x) is int:route.extend([resolve(self.t,path[:j])[1],x])
        outputs=[arr('f',[0])*((5+2*len(moves))*h) for h in WIDTH]
        for z in ([g] if g else range(1,50)):
            bank,size,cut,dead,pairs=self.bank(z)
            rc=self.lib.read_node(len(self.t.trunk),len(self.nodes),ptr(self.meta),ptr(self.kids),
                ptr(self.top),ptr(bank),size,cut,ptr(self.masks),ptr(dead),ptr(self.rank),ptr(pairs),
                i,ptr(route),len(route)//2,sum(1<<x for x in board[3:]),ptr(self.weights),*map(ptr,outputs))
            del bank
            check(rc==0,('invalid strategy',rc))
        sides=[]
        for s,(h,out) in enumerate(zip(WIDTH,outputs)):
            k=len(moves) if actor==s else 0
            self.lib.finish(h,k,int(not g),invested[s],ptr(out))
            rows=[]
            for j in range(h):
                own=out[j];mass=mul(own,out[h+j])
                valid=mass>0
                strat=[out[(5+k+a)*h+j] for a in range(k)] if valid and k else None
                if strat:check(abs(sum32(strat)-1)<1e-5,'invalid normalization')
                rows.append(dict(combo=self.names[s][j],weight=own,compatibleMass=mass,
                     reachGivenBoard=div(mass,out[2*h+j]),strategy=strat,
                     actionEvBb=[out[(5+a)*h+j] for a in range(k)] if strat else None,
                     evBb=out[3*h+j] if valid else None,equity=out[4*h+j] if valid and n.kind!='f' else None,
                     status='available' if valid else 'blocked' if not out[2*h+j] else 'unreachable'))
            total=sum32(x['compatibleMass'] for x in rows)
            def avg(col,a=None):
                return div(sum32(mul(x['compatibleMass'],x[col] if a is None else x[col][a])
                                 for x in rows if x['compatibleMass']),total)
            sides.append(dict(rows=rows,denominator=total,evBb=avg('evBb'),
                        equity=avg('equity') if n.kind!='f' else None,
                        frequencies=[avg('strategy',a) for a in range(k)] if k else None,
                        reachGivenBoard=div(total,sum32(out[2*h:3*h]))))
        check(abs(sides[0]['denominator']-sides[1]['denominator'])<max(.00001,sides[0]['denominator']*.00001),
              'seat mass')
        result=dict(path=steps(path),board=[DECK[x] for x in board],actor=actor,investedCbb=invested,
                    actions=moves,kind={'d':'decision','c':'chance','s':'showdown','f':'fold'}[n.kind],
                    id=i+(g-1)*len(self.t.group) if g else i,seats=sides)
        if len(self.cache)>16:self.cache.pop(next(iter(self.cache)))
        self.cache[mark]=result
        return result

    def report(self,path):
        g,i,board,_=resolve(self.t,path)
        check(self.nodes[i].kind=='c','not a public deal')
        rows=[]
        for r in CARDS:
            if r in board:continue
            v=self.query(path+[DECK[r]])
            a,b=v['seats']
            rows.append(dict(card=DECK[r],mass=a['denominator'],bbEv=a['evBb'],sbEv=b['evBb'],
                        bbEquity=a['equity'],sbEquity=b['equity'],actions=v['actions'],
                        frequencies=a['frequencies'],reachGivenBoard=a['reachGivenBoard']))
        total=sum32(x['mass'] for x in rows)
        for x in rows:x['probability']=div(x['mass'],total)
        if total:check(abs(sum32(x['probability'] for x in rows)-1)<1e-5,'public probability')
        return rows
