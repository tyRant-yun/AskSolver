"""Post-trial diagnostics, same ten boundaries, no CUDA context or new training."""
import argparse
from array import array
import json
import csv
from math import fsum
from pathlib import Path
import subprocess
import sys
import tempfile
from time import perf_counter as now

from game import HERE, Game, SEATS, compatible, joint, masses, require
from batch import Shape, Audit, bind
from metrics import assess, rollup, weighted, pct
from pilot import save
from resources import host


def old_weights(g,i):
    if not i:
        return g.old
    parent,a=g.parents[i]
    w=old_weights(g,parent).copy()
    s=g.nodes[parent]["actor"]
    w[s]=[v*p for v,p in zip(w[s],g.turn_policy[parent][a],strict=True)]
    return w


def runout(g):
    """Independent all-in check, directly enumerating both physical hands."""
    ranks=list(g.board_ranks.values())
    pairs=array("b")
    # Compare all 44 legal runouts for each compatible pair once, no assumptions
    # about rank ordering, public-card ordering or hand symmetry.
    for i,a in enumerate(g.masks[0]):
        for j,b in enumerate(g.masks[1]):
            if a&b:
                pairs.append(0)
                continue
            value=count=0
            for x,y in ranks:
                if x[i] and y[j]:
                    count+=1
                    value+=(x[i]>y[j])-(x[i]<y[j])
            require(count==44,"chance denominator")
            pairs.append(value)
    worst=0.
    for k,trail in g.chances.items():
        if trail[-1]!=9000:
            continue
        n=len(g.masks[1])
        for s in SEATS:
            opp=g.weights[k][1-s]
            for h,actual in enumerate(g.allin(k,s)):
                z=pairs[h*n:(h+1)*n] if s==0 else pairs[h::n]
                want=fsum(x*w for x,w in zip(z,opp,strict=True))*(10000 if s==0 else -10000)/44
                worst=max(worst,abs(want-actual)/fsum(opp)/100)
    require(worst<1e-9,"all-in rollback")
    return worst


def conditional_backup(g,root,values):
    """Walk in conditional bb, in contrast to the primary raw-CFV sum."""
    s=g.nodes[root]["actor"]
    v=1-s
    def mass(i):
        return compatible(g.masks[s],g.masks[v],g.weights[i][v])
    def walk(i):
        n=g.nodes[i]
        if n["kind"]=="terminal":
            return [n["payoutCbb"]*(.01 if n["folder"]!=s else -.01)]*len(g.masks[s])
        den=mass(i)
        if n["kind"]=="chance":
            if g.chances[i][-1]==9000:
                return [x/d/100 for x,d in zip(g.allin(i,s),den,strict=True)]
            ev=[0.]*len(den)
            prob=[0.]*len(den)
            for a in n["actions"]:
                c=a["card"]
                w=g.block(g.weights[i],c)
                comp=compatible(g.masks[s],g.masks[v],w[v])
                raw=values[i,c][0][s]
                for h,rank in enumerate(g.board_ranks[c][s]):
                    if rank:
                        p=comp[h]/(44*den[h])
                        prob[h]+=p
                        ev[h]+=p*raw[h]/comp[h]/100
            require(max(abs(p-1) for p in prob)<1e-10,"conditional deal")
            return ev
        out=[0.]*len(den)
        for a,e in enumerate(n["actions"]):
            j=e["child"]
            p=g.turn_policy[i][a] if n["actor"]==s else [x/y for x,y in zip(mass(j),den,strict=True)]
            out=[z+f*x for z,f,x in zip(out,p,walk(j),strict=True)]
        return out
    return [walk(e["child"]) for e in g.nodes[root]["actions"]]


def main(args):
    start=now()
    summary=json.loads((args.trial/"summary.json").read_bytes())
    with (args.trial/"rivers.csv").open() as fp:
        rows={(int(r["chance"]),r["river"]):r for r in csv.DictReader(fp)}
    g=Game(args.lab)
    bind(g)  # Pinned packing functions only, never instantiate a GPU driver here.
    require(len(rows)==len(g.cases)==summary["cases"],"case mismatch")
    g.make_ranks()
    allin_error=runout(g)
    prep=now()-start
    tables={}
    info={}
    compare_s=0.
    dll=args.dll
    audit=Audit(dll)
    with g.archive.open("rb") as fp:
        for chance,trail in g.chances.items():
            if trail[-1]==9000:
                continue
            sh=Shape(g,chance)
            old=old_weights(g,chance)
            for i,c,j in g.cases:
                if i!=chance:
                    continue
                raw,_=sh.archived(g,fp,j)
                r=g.board_ranks[c]
                prev=g.block(old,c)
                w=g.block(g.weights[i],c)
                t=now()
                before=audit.run(sh,g.masks,r,prev,raw)
                after=audit.run(sh,g.masks,r,w,raw)
                compare_s+=now()-t
                tables[i,c]=after
                mass=joint(g.masks,w)
                previous=assess(before,prev,joint(g.masks,prev))["half_cbb"]/sh.pot*100
                current=assess(after,w,mass)["half_cbb"]/sh.pot*100
                row=rows[i,c]
                require(abs(current-float(row["replay_half_pct"]))<1e-10,"receipt drift")
                info[i,c]=dict(mass=mass,old=previous,current=current,
                               refresh=float(row["refresh_half_pct"]),selected=int(row["selected"]),
                               ref=float(row["reference_half_pct"]))
    by_path=[]
    for i in [None]+sorted(set(x for x,c in info)):
        z=[r for (k,c),r in info.items() if k==i or i is None]
        sel=[r for r in z if r["selected"]]
        def mean(rows,key):
            return weighted([r[key] for r in rows],[r["mass"] for r in rows]) if rows else None
        by_path.append(dict(chance=i or "all",count=len(z),selected=len(sel),
                            worsened=sum(r["refresh"]>r["current"] for r in sel),
                            old_local_half_pct=mean(z,"old"),new_local_half_pct=mean(z,"current"),
                            refresh_local_half_pct=mean(z,"refresh"),reference_local_half_pct=mean(z,"ref"),
                            selected_before_pct=mean(sel,"current"),selected_after_pct=mean(sel,"refresh")))
    ev=rollup(g,tables)
    br=rollup(g,{k:(v[1],v[0]) for k,v in tables.items()})
    probes=[]
    check=0.
    for root in g.roots:
        q=g.backup(root,ev)
        response=g.backup(root,br)
        independent=conditional_backup(g,root,tables)
        check=max(check,max(abs(x-y) for a,b in zip(q,independent) for x,y in zip(a,b)))
        for move,e in enumerate(g.nodes[root]["actions"]):
            if e["action"]=="Fold" or e["toCbb"]==9000:
                continue
            s=g.nodes[root]["actor"]
            dist=masses(g.masks,g.weights[root],s)
            freq=g.turn_policy[root][move]
            on_path=[w*f for w,f in zip(dist,freq)]
            gain=[x-y for x,y in zip(response[move],q[move])]
            rare=[f<.01 for f in freq]
            require(min(gain)>-1e-7,"negative gain")
            probes.append(dict(turn_node=root,move=e["action"],to_bb=e["toCbb"]/100,
                               frequency_pct=100*weighted(freq,dist),
                               rare_at_parent_pct=pct(rare,dist),rare_on_action_pct=pct(rare,on_path),
                               river_br_gain_parent_bb=weighted(gain,dist),
                               river_br_gain_action_bb=weighted(gain,on_path)))
    require(check<1e-9,"turn backup mismatch")
    save(args.out/"drift.csv",by_path)
    save(args.out/"opportunities.csv",probes)
    save(args.out/"diagnostic.json",dict(allin_max_bb=allin_error,backup_max_bb=check,
         old_new_audit_cpu_s=compare_s,prepare_including_direct_s=prep,
         wall_s=now()-start,host=host(),num_subgames=len(rows),gpu_training=False))
    print(by_path[0],check,allin_error,now()-start)
    for probe in probes:
        print(probe)


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--lab",type=Path,default=Path.home()/"Riverline-GPU-Astra-20261212")
    parser.add_argument("--trial",type=Path,default=HERE.parents[1]/"target"/"reach-replay")
    parser.add_argument("--out",type=Path,required=True)
    parser.add_argument("--dll",type=Path,help=argparse.SUPPRESS)
    params=parser.parse_args()
    if params.dll:
        main(params)
    else:
        params.out.mkdir(parents=True,exist_ok=False)
        # Windows holds loaded DLLs open until the process exits.
        with tempfile.TemporaryDirectory(prefix="reach-audit-") as temp:
            dll=Path(temp)/"oracle.dll"
            subprocess.run(["g++","-std=c++20","-O3","-ffp-contract=off","-static","-shared",
                            HERE/"oracle.cpp","-o",dll],check=True,timeout=45)
            subprocess.run([sys.executable,"-B",Path(__file__).resolve(),"--lab",params.lab,
                            "--trial",params.trial,"--out",params.out,"--dll",dll],
                           check=True,timeout=150)
