"""Create tiny *fixed-policy* archives from independently authored physical ranges.
No native training; only an explicit host freeze/write/evaluate for Full. All
source and output are external to the user workspace. Golden EV values are NOT
used for physical archive values.
"""
import argparse
from fractions import Fraction
from hashlib import sha256
import json
from pathlib import Path
import sys
from time import perf_counter

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument("--core",type=Path,required=True)
    ap.add_argument("--output",type=Path,required=True)
    args=ap.parse_args()
    from subprocess import check_output
    core=args.core.resolve(strict=True); out=args.output.resolve()
    if out.exists():
        raise ValueError("output must be a new directory")
    if out == core or core in out.parents:
        raise ValueError("isolated output must be outside Core checkout")
    core_commit=check_output(["git","rev-parse","HEAD"],cwd=core,text=True).strip()
    sys.path.insert(0,str(core))
    import numpy as np
    from study.rlp import _reader
    from study.policy_archive import save_rlp_policy
    from study.parallel_full import save
    q=json.loads((Path(__file__).parent/"range-input.json").read_text(encoding="utf8"))
    value=lambda v:float(Fraction(v))
    norm=lambda c: frozenset((c[:2],c[2:]))
    heroes={norm(r["combo"]):r for r in q["hero"]}
    opponents={norm(r["combo"]):r for r in q["opponent"]}
    menus={street:[{"bet":"","raise":""} for _ in range(2)] for street in ("flop","turn","river")}
    menus["flop"][0]["bet"]="50%"
    menus["flop"][1]["bet"]="50%"
    menus["turn"][0]["bet"]="33%,75%"
    spec=dict(format="riverline-resident-flop/2",board=q["flop"],pot=2000,stack=10000,minBet=100,
              ranges=[{r["combo"]:1 for r in rows} for rows in [q["hero"],q["opponent"]]],
              streetMenus=menus,raiseCaps={k:0 for k in menus})
    reader=_reader(None)
    game=reader.Game(spec);tree=reader.Tree(game)
    if tree.nodes>200000: raise ValueError(f"fixture tree too large: {tree.nodes}")
    tree.layouts(game.masks,game.cards)
    sizes=list(reader.bank_sizes(tree))
    if 4*sum(sizes)>16*1024**2: raise ValueError("fixture raw bank limit exceeded")
    root=tree.trunk[0];ip_idx=root.edges[0][1];ip=tree.trunk[ip_idx]
    chance_idx=ip.edges[0][1];chance=tree.trunk[chance_idx]
    target_idx=chance.edges[0][1]
    target=tree.group[target_idx-tree.ntrunk]
    group=game.cards.index(reader.DECK.index("2h"))+1
    # Verify our path and menus before producing bytes.
    assert (root.kind,root.seat,ip.kind,ip.seat,chance.kind,target.kind,target.seat)==("d",0,"d",1,"c","d",0)
    assert [a for a,_ in root.edges]==[0,1000] and [a for a,_ in ip.edges]==[0,1000]
    assert [a for a,_ in target.edges]==[0,660,1500]
    def set_rows(bank,g,i,node,values):
        width=tree.widths[node.seat]
        if g==0: offset,pitch,inverse=node.offset,width,range(width)
        else:
            _,_,maps,inv=tree.infos[g-1]
            slot=tree.keys[i];offset,packed=maps[node.seat][2*slot:2*slot+2]
            ordinal,pitch=divmod(packed,65536);inverse=inv[node.seat][ordinal*width:(ordinal+1)*width]
        for row_idx,c in enumerate(game.hands[node.seat]):
            j=inverse[row_idx]
            if j==65535: continue
            vals=values(norm(c))
            assert len(vals)==len(node.edges) and abs(sum(vals)-1)<1e-10
            for a,v in enumerate(vals):bank[offset+a*pitch+j]=v
    source=out/"controlled.rlp"
    out.mkdir()
    began=perf_counter()
    hashes=[]
    with source.open("xb") as fp:
        for g,n in enumerate(sizes):
            bank=np.ones(n,dtype="<f4")
            if g==0:
                def root_strategy(c):
                    w=value(heroes[c]["reach"]);return [w,1-w]
                def ip_strategy(c):
                    w=value(opponents[c]["reach"]);return [w,1-w]
                set_rows(bank,g,0,root,root_strategy)
                set_rows(bank,g,ip_idx,ip,ip_strategy)
            if g==group:
                def turn_strategy(c):
                    s=heroes[c]["strategy"];return [value(v) for v in s] if s else [1,0,0]
                set_rows(bank,g,target_idx,target,turn_strategy)
            raw=bank.tobytes();hashes.append(sha256(raw).hexdigest());fp.write(raw)
        data=json.dumps(spec,separators=(",",":"))
        summary=dict(inputSha256=sha256(data.encode()).hexdigest(),algorithm=reader.DCFR,
                     publicNodes=tree.nodes,handCounts=game.widths,fp32TableBytes=tree.state,
                     gpu=dict(rounds=0,nodes=tree.nodes),memory=dict(resident_samples=1),
                     policyValidated=True,quality="not-evaluated",contextVerified=True)
        # RLP wire is used for reproducible synthetic data; this is not a GPU
        # solve nor a claim of convergence. Some legacy readers require rounds>=1
        # as structural metadata; never turn this into training-quality evidence.
        summary["gpu"]["rounds"]=1
        manifest=reader.write_manifest(fp,json.dumps(dict(format=reader.FORMAT,outcome="complete",input=data,banks=hashes,summary=summary)).encode())
    policy=save_rlp_policy(source,manifest,out/"controlled-policy.rls")
    full=save(source,manifest,out/"controlled-full.rls",workers=1)
    for name,r in [("policy",policy),("full",full)]:
        r["title"]="Independent fixed-policy test fixture (no solve)"
        (out/f"{name}-receipt.json").write_text(json.dumps(r,indent=2),encoding="utf8")
    index=dict(coreCommit=core_commit,sourceManifestSha256=manifest,publicNodes=tree.nodes,rawBytes=4*sum(sizes),
               provenance="synthetic-controlled-fp32-raw; no solver training, never label as GTO",
               elapsedSeconds=perf_counter()-began,path=q["identity"]["path"],
               files=[dict(name=p.name,bytes=p.stat().st_size,sha256=sha256(p.read_bytes()).hexdigest()) for p in (source,out/"controlled-policy.rls",out/"controlled-full.rls")])
    (out/"index.json").write_text(json.dumps(index,indent=2),encoding="utf8")
    print(json.dumps(index))

if __name__=="__main__":
    main()
