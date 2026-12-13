"""Bounded, offline, one-GPU replay experiment. Outputs only aggregate data."""
import argparse
import csv
import json
from math import fsum
from pathlib import Path
import platform
from statistics import median
import subprocess
import sys
import tempfile
from time import perf_counter as now

from game import Game, CFG, HERE, digest, joint, require
from batch import Audit, Shape, Resident, bind, delta
from metrics import assess, evaluate, select, support
from resources import device, host, Monitor


def save(path, data):
    with path.open("x",encoding="utf-8",newline="") as fp:
        if path.suffix==".csv":
            writer=csv.DictWriter(fp,fieldnames=list(data[0]),lineterminator="\n")
            writer.writeheader()
            writer.writerows(data)
        else:
            json.dump(data,fp,indent=2,allow_nan=False,ensure_ascii=False)
            fp.write("\n")


def audit_check(game,oracle):
    """No CUDA context is created here."""
    worst=0.
    with game.archive.open("rb") as fp:
        for i,c,j in game.cases:
            if c!="Jh":
                continue
            sh=Shape(game,i)
            raw,_=sh.archived(game,fp,j)
            w=game.block(game.weights[i],c)
            ranks=game.board_ranks[c]
            args=(sh,game.masks,ranks,w,raw)
            a=oracle.run(*args)
            b=oracle.run(*args,direct=True)
            worst=max(worst,delta(a,b,support(game,w,ranks)))
            require(assess(a,w,joint(game.masks,w))["residual_cbb"]<1e-7,"oracle zero sum")
    require(worst<1e-9,"brute-force audit mismatch")
    return worst


class Pilot:
    def __init__(self, game, oracle, monitor):
        self.g=game
        self.audit=oracle
        self.mon=monitor
        self.tables={k:{} for k in ("replay","refresh","earlier","reference")}
        self.rows={}
        self.cost=[]
        self.selected=None
        self.peak=0
        self.cuda_delta=0
        self.max_abs_bb=0.
        self.min_host=host()["free_bytes"]
        self.cache_bytes=0

    def compare(self,result,label,key,values=None,check_direct=False):
        i,c=key
        sh=self.shape
        w=self.weights
        start=now()
        cpu=self.audit.run(sh,self.g.masks,self.ranks,w,result)
        row=self.rows[key]
        mass=row["joint"]
        proof=assess(cpu,w,mass)
        require(proof["residual_cbb"]<1e-6 and proof["half_cbb"]>=-1e-6,"oracle identity")
        row[label+"_half_pct"]=100*proof["half_cbb"]/sh.pot
        row[label+"_residual_cbb"]=proof["residual_cbb"]
        if check_direct:
            other=self.audit.run(sh,self.g.masks,self.ranks,w,result,direct=True)
            require(delta(cpu,other,self.comp)<1e-9,"reference pair enumeration")
        if values is not None:
            # Audit GPU replay, but keep GPU values for the candidate.
            diff=delta(cpu,values,self.comp)
            self.max_abs_bb=max(self.max_abs_bb,diff)
            require(diff<.001, f"GPU vs FP64 drift {diff}")
            row[label+"_fp64_max_bb"]=diff
        self.tables[label][key]=cpu if values is None else values
        return now()-start

    def phase(self,phase):
        game=self.g
        phase_wall=now()
        for i,trail in game.chances.items():
            if trail[-1]==9000:
                continue
            jobs=[(c,j) for k,c,j in game.cases if i==k and
                  (phase!="refresh" or (i,c) in self.selected)]
            if not jobs:
                continue
            start=now()
            self.shape=sh=Shape(game,i)
            if phase=="replay":
                self.cache_bytes+=4*sum(sh.sizes)*len(jobs)
            self.mon.check()
            mem=host()
            self.min_host=min(self.min_host,mem["free_bytes"])
            require(mem["free_bytes"]>2**31 and mem["commit_free_bytes"]>2**30, "host pressure")
            runner=Resident(sh,game)
            self.peak=max(self.peak,runner.d.bytes["owned"])
            setup=now()-start
            gpu_s=read_s=audit_s=short_s=0.
            samples=[]
            with game.archive.open("rb") as fp:
                try:
                    for c,j in jobs:
                        self.mon.check()
                        key=i,c
                        self.ranks=game.board_ranks[c]
                        self.weights=w=game.block(game.weights[i],c)
                        self.comp=support(game,w,self.ranks)
                        mass=joint(game.masks,w)
                        require(mass>0,"zero reach")
                        if phase=="replay":
                            self.rows[key]={"joint":mass,"pot_bb":sh.pot/100}
                        if phase!="reference":
                            t=now()
                            raw,mix=sh.archived(game,fp,j)
                            read_s+=now()-t
                        runner.set_ranges(self.ranks,w)
                        if phase=="reference":
                            # Discard both candidate state and initial policy.
                            runner.reset()
                            prev=0
                            for label,n in zip(("earlier","reference"),CFG["reference_rounds"],strict=True):
                                banks,seconds=runner.advance(n-prev)
                                gpu_s+=seconds
                                audit_s+=self.compare(banks,label,key,
                                                       check_direct=(c=="Jh" and label=="reference"))
                                prev=n
                        else:
                            if phase=="refresh":
                                runner.reset(mix)
                                raw,seconds=runner.advance(CFG["refresh_rounds"])
                                short_s+=seconds
                                mix=None
                            values,seconds=runner.frozen(mix,self.ranks,
                                                         CFG["repeat"] if phase=="replay" else 1)
                            samples.append(median(seconds))
                            gpu_s+=fsum(seconds)
                            audit_s+=self.compare(raw,phase,key,values)
                    runner.sample()
                    self.cuda_delta=max(self.cuda_delta,runner.sampled)
                    traffic=runner.d.bytes
                finally:
                    runner.close()
            wall=now()-start
            self.cost.append(dict(phase=phase,chance=i,river_count=len(jobs),nodes_per_river=sh.count,
                                  setup_s=setup,decode_s=read_s,fp64_audit_s=audit_s,
                                  training_s=gpu_s if phase=="reference" else short_s,
                                  replay_all_repeats_s=gpu_s if phase!="reference" else 0.,
                                  replay_one_sum_median_s=fsum(samples),wall_s=wall,
                                  h2d=traffic["upload"],d2h=traffic["diagnostic_readback"],
                                  device_bytes=traffic["owned"],sampled_cuda_delta=runner.sampled))
            print(phase,i,len(jobs),f"wall={wall:.3f}s",flush=True)
        return now()-phase_wall

    def run(self,dest):
        replay=self.phase("replay")
        t=now()
        self.selected,scores=select(self.g,self.tables["replay"])
        pick=now()-t
        # Write the choice before computing either teacher. No strategy vectors on disk.
        save(dest/"selection.csv",[dict(chance=i,river=c,score_bb=scores[i,c],
                                        selected=int((i,c) in self.selected)) for i,c in scores])
        self.tables["refresh"]=self.tables["replay"].copy()
        refresh=self.phase("refresh")
        for k,r in self.rows.items():
            if k not in self.selected:
                for field in ("half_pct","fp64_max_bb","residual_cbb"):
                    r["refresh_"+field]=r["replay_"+field]
        ref=self.phase("reference")
        t=now()
        summary,decisions,boundaries,rivers=evaluate(self.g,self.tables,self.selected,scores,self.rows)
        save(dest/"cost.csv",self.cost)
        save(dest/"decisions.csv",decisions)
        save(dest/"boundaries.csv",boundaries)
        save(dest/"rivers.csv",rivers)
        summary.update(cache_bytes=self.cache_bytes,peak_device_bytes=self.peak,
                       max_sampled_cuda_delta=self.cuda_delta,host_min_free_sample=self.min_host,
                       replay_phase_s=replay,selector_s=pick,refresh_phase_s=refresh,reference_phase_s=ref,
                       metrics_s=now()-t,gpu_max_error_bb=self.max_abs_bb,
                       input_cases=len(self.g.cases),rule_checks=self.g.tree,reach=self.g.proof)
        return summary


def worker(args,dll):
    t=now()
    start=host()
    game=Game(args.lab)
    bind(game)
    load_time=now()-t
    oracle=Audit(dll)
    u=now()
    game.make_ranks()
    ranks=now()-u
    u=now()
    worst=audit_check(game,oracle)
    control=now()-u
    print("CPU audit",worst,game.proof,flush=True)
    if args.mode=="preflight":
        return
    settings=device()
    mon=Monitor()
    u=now()
    try:
        pilot=Pilot(game,oracle,mon)
        summary=pilot.run(args.out)
    finally:
        samples=mon.close()
    summary.update(hardware=settings,nvml=samples,host_before=start,host_after=host(),
                   python=platform.python_version(),load_check_s=load_time,ranks_s=ranks,
                   fp64_control_s=control,oracle_max_error_bb=worst,monitor_span_s=now()-u,
                   worker_s=now()-t,config_sha256=digest(HERE/"pilot.json"),
                   input_mode="current FP32-derived check/check, unchanged 448-round turn policy",
                   code_sha256={p.name:digest(p) for p in sorted(HERE.iterdir()) if p.suffix in (".py",".cpp")})
    save(args.out/"summary.json",summary)
    print("Screen",summary["screen_pass"],"worker seconds",summary["worker_s"],flush=True)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode",choices=["preflight","pilot"])
    parser.add_argument("--lab",type=Path,default=Path.home()/"Riverline-GPU-Astra-20261212")
    parser.add_argument("--out",type=Path,default=HERE.parents[1]/"target"/"reach-replay")
    parser.add_argument("--child",type=Path,help=argparse.SUPPRESS)
    args=parser.parse_args()
    if args.child:
        worker(args,args.child)
        return
    require(CFG["budget_wall_s"]<=540 and CFG["turn_bet_cbb"]==[400,2400]
            and 0<CFG["refresh_limit"]<=.2 and CFG["reference_rounds"]==[320,640]
            and CFG["refresh_rounds"]==60 and CFG["device_limit_mib"]<=64,"bounded pilot")
    args.out=args.out.resolve()
    if args.mode=="pilot":
        args.out.mkdir(parents=True,exist_ok=False)
    start=now()
    compiler=subprocess.check_output(["g++","--version"],text=True,timeout=5).splitlines()[0]
    with tempfile.TemporaryDirectory(prefix="riverline-oracle-") as d:
        dll=Path(d)/"check.dll"
        flags=["-std=c++20","-O3","-Wall","-Wextra","-Werror","-ffp-contract=off","-static","-shared"]
        subprocess.run(["g++",*flags,HERE/"oracle.cpp","-o",dll],check=True,timeout=45)
        launched=now()
        result="stopped"
        try:
            subprocess.run([sys.executable,"-B","-u",Path(__file__).resolve(),args.mode,
                            "--lab",args.lab.resolve(),"--out",args.out,"--child",dll],
                           check=True,timeout=CFG["budget_wall_s"])
            result="complete"
        finally:
            if args.mode=="pilot":
                save(args.out/"run.json",dict(result=result,compiler=compiler,flags=flags,
                     build_s=launched-start,child_s=now()-launched,end_to_end_s=now()-start,
                     timeout_s=CFG["budget_wall_s"]))
                print(result,"end-to-end",now()-start,flush=True)


if __name__=="__main__":
    main()
