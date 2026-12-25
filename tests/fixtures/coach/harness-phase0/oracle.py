"""Independent exact-rational judge. No Product, Core, solver, or model imports.

The input is a controlled synthetic range, not a GTO solution. Expected
values are only arithmetic or combinatorial facts. --freeze is for the
initial review; normal execution verifies the committed golden bytes.
"""
import argparse
from collections import Counter
from fractions import Fraction as F
from hashlib import sha256
from itertools import combinations
import json
from pathlib import Path

HERE=Path(__file__).resolve().parent
RANKS="23456789TJQKA"
SUITS="cdhs"
DECK=[r+s for r in RANKS for s in SUITS]
RUNS=[set("A2345")]+[set(RANKS[i:i+5]) for i in range(9)]

def cards(combo):
    c=(combo[:2],combo[2:])
    assert len(combo)==4 and len(set(c))==2 and all(x in DECK for x in c),combo
    return c

def canonical(combo):
    return "".join(sorted(cards(combo),key=DECK.index))

def fmt(value):
    if value is None:return None
    if isinstance(value,F):
        return str(value)
    if isinstance(value,dict):
        return {key:fmt(x) for key,x in value.items()}
    if isinstance(value,(tuple,list)):
        return [fmt(x) for x in value]
    return value

def made_category(hole,board):
    # Independent brute-force five-card classification, not product draw code.
    def rank(hand):
        values=Counter(x[0] for x in hand)
        counts=sorted(values.values(),reverse=True)
        flush=len({x[1] for x in hand})==1
        straight=any(run<=set(values) for run in RUNS)
        if flush and straight:return 8
        if counts[0]==4:return 7
        if counts[:2]==[3,2]:return 6
        if flush:return 5
        if straight:return 4
        if counts[0]==3:return 3
        if counts[:2]==[2,2]:return 2
        if counts[0]==2:return 1
        return 0
    return ["high-card","pair","two-pair","set-or-trips","straight","flush","full-house","quads","straight-flush"][
        max(rank(h) for h in combinations([*hole,*board],5))]

def origin_and_current(combo,flop,board):
    hole=cards(combo)
    if set(hole)&set(board):
        return dict(blocked=True,origin=[],current=[],straightCompletionRanks=[],nominalFlushCards=[],
                    nominalCombinedCompletionCards=[],boardOnlyFlushSuits=[],boardOnlyFlushBackdoorSuits=[],
                    boardOnlyMadeFlushSuits=[],boardOnlyStraightCompletionRanks=[],made=None)
    assert board[:3]==flop
    origin=[]; current=[]; board_only=[]; board_backdoor=[]; board_flush=[];flush_cards=set()
    for s in SUITS:
        own=sum(c[1]==s for c in hole)
        bf=sum(c[1]==s for c in flop)
        bc=sum(c[1]==s for c in board)
        if own:
            if own+bf==4:origin.append(dict(suit=s,kind="frontdoor"))
            elif own+bf==3:origin.append(dict(suit=s,kind="backdoor"))
            elif own+bf>=5:origin.append(dict(suit=s,kind="made"))
            if own+bc>=5:current.append(dict(suit=s,kind="made"))
            elif len(board)<5 and own+bc==4:
                current.append(dict(suit=s,kind="direct"))
                flush_cards.update(c for c in DECK if c[1]==s and c not in [*hole,*board])
            elif len(board)==3 and own+bc==3:current.append(dict(suit=s,kind="backdoor"))
        elif len(board)<5 and bc==4:
            board_only.append(s)
        elif not own and len(board)==3 and bc==3:
            board_backdoor.append(s)
        elif not own and bc==5:
            board_flush.append(s)
    visible={c[0] for c in [*hole,*board]}
    public={c[0] for c in board}
    straight_cards=set();board_only_straight=set()
    if len(board)<5 and not any(run<=visible for run in RUNS):
        for c in DECK:
            if c in [*hole,*board]:continue
            if any(run<=visible|{c[0]} and not run<=public|{c[0]} for run in RUNS):
                straight_cards.add(c)
            if any(run<=public|{c[0]} for run in RUNS):
                board_only_straight.add(c[0])
    return dict(blocked=False,origin=origin,current=current,
                straightCompletionRanks=[r for r in RANKS if any(c[0]==r for c in straight_cards)],
                nominalFlushCards=[c for c in DECK if c in flush_cards],
                nominalCombinedCompletionCards=[c for c in DECK if c in straight_cards|flush_cards],
                boardOnlyFlushSuits=board_only,boardOnlyFlushBackdoorSuits=board_backdoor,
                boardOnlyMadeFlushSuits=board_flush,boardOnlyStraightCompletionRanks=[r for r in RANKS if r in board_only_straight],
                made=made_category(hole,board))

def w_for(combo,reach,opponent,board):
    h=set(cards(combo))
    if h&set(board):return F(0),F(0)
    mass=sum((F(x["reach"]) for x in opponent if not set(cards(x["combo"]))&h),F(0))
    return mass,F(reach)*mass

def mean(num,den):
    return num/den if den else None

def rows(input):
    out=[]
    for x in input["hero"]:
        cat=origin_and_current(x["combo"],input["flop"],input["board"])
        assert not cat["blocked"]
        opp,w=w_for(x["combo"],x["reach"],input["opponent"],input["board"])
        origins={c["suit"]:c["kind"] for c in cat["origin"]}
        direct=[c for c in cat["current"] if c["kind"]=="direct"]
        group="other"
        if any(origins.get(c["suit"])=="frontdoor" for c in direct):group="frontdoor-current-direct"
        elif any(origins.get(c["suit"])=="backdoor" for c in direct):group="backdoor-current-direct"
        out.append(dict(combo=canonical(x["combo"]),reach=F(x["reach"]),opponentMass=opp,jointMass=w,
                        strategy=None if x["strategy"] is None else [F(v) for v in x["strategy"]],
                        actionEv=None if x["actionEv"] is None else [F(v) for v in x["actionEv"]],
                        eq=None if x["eq"] is None else F(x["eq"]),match=x["match"],
                        group=group,partial=x["valueInPartial"],classification=cat))
    assert len({r["combo"] for r in out})==len(out)
    for r in out:
        if r["jointMass"]>0:assert sum(r["strategy"])==1
    return out

def scale(rows):
    return sum((r["jointMass"] for r in rows),F(0))

def group_result(group,whole,value_state="full"):
    pos=[r for r in group if r["jointMass"]>0]
    W=scale(pos); wholeW=scale(whole)
    selected=[sum((r["jointMass"]*r["strategy"][a] for r in pos),F(0)) for a in range(3)]
    ready=[r for r in pos if value_state=="full" or
           value_state=="partial" and r["partial"]=="ready"]
    K=scale(ready)
    ready_selected=[sum((r["jointMass"]*r["strategy"][a] for r in ready),F(0)) for a in range(3)]
    fixed=[mean(sum((r["jointMass"]*r["actionEv"][a] for r in ready),F(0)),K) for a in range(3)]
    chosen=[mean(sum((r["jointMass"]*r["strategy"][a]*r["actionEv"][a] for r in ready),F(0)),
                 ready_selected[a]) for a in range(3)]
    ev=mean(sum((r["jointMass"]*sum(p*v for p,v in zip(r["strategy"],r["actionEv"],strict=True))
                 for r in ready),F(0)),K)
    return dict(rows=len(group),positiveRows=len(pos),mass=W,share=mean(W,wholeW),
        frequencies=[mean(x,W) for x in selected],wholeRangeBranchContribution=[mean(x,wholeW) for x in selected],
        readyRows=len(ready),readyMass=K,readyCoverage=mean(K,W),readySelectedMass=ready_selected,
        readyFixedActionEvBb=fixed,readySelectionConditionedEvBb=chosen,readyWeightedStrategyEvBb=ev,
        readyWeightedEq=mean(sum((r["jointMass"]*r["eq"] for r in ready),F(0)),K),
        valueScope="all-positive-rows" if W and K==W else "subset-only" if K else "unavailable")

def golden(input):
    rs=rows(input)
    groups=("frontdoor-current-direct","backdoor-current-direct","other")
    by={g:[r for r in rs if r["group"]==g] for g in groups}
    legal_cards=[c for c in DECK if c not in input["board"]]
    legal_counts={g:0 for g in groups}
    for hole in combinations(legal_cards,2):
        cat=origin_and_current("".join(hole),input["flop"],input["board"])
        direct={x["suit"] for x in cat["current"] if x["kind"]=="direct"}
        origins={x["suit"]:x["kind"] for x in cat["origin"]}
        label="frontdoor-current-direct" if any(origins.get(s)=="frontdoor" for s in direct) else (
            "backdoor-current-direct" if any(origins.get(s)=="backdoor" for s in direct) else "other")
        legal_counts[label]+=1
    legal_coverage={g:dict(legal=legal_counts[g],archivedLegal=len(by[g]),
                           absentLegal=legal_counts[g]-len(by[g]),positive=sum(r["jointMass"]>0 for r in by[g]),
                           zeroReach=sum(r["jointMass"]==0 for r in by[g])) for g in groups}
    full={g:group_result(group,rs) for g,group in by.items()}
    partial={g:group_result(group,rs,"partial") for g,group in by.items()}
    deferred={g:group_result(group,rs,"deferred") for g,group in by.items()}
    # Explicit comparison estimand: same rank, same made class, same current
    # nominal straight ranks, both positive current direct flush. Equalized
    # compatible mass min(wA,wB), no causal conclusion.
    matched=[]
    for key in ("QJ","JT","76","43"):
        a,b=([r for r in by[g] if r["match"]==key and r["jointMass"]>0] for g in groups[:2])
        assert len(a)==len(b)==1
        a,b=a[0],b[0]
        assert a["classification"]["made"]==b["classification"]["made"]
        assert a["classification"]["straightCompletionRanks"]==b["classification"]["straightCompletionRanks"]
        matched.append((a,b,min(a["jointMass"],b["jointMass"])))
    common=sum((w for _,_,w in matched),F(0))
    shared=[ [mean(sum((w*(a,b)[s]["strategy"][i] for a,b,w in matched),F(0)),common)
               for i in range(3)] for s in (0,1)]
    matched_combos={r["combo"] for a,b,_ in matched for r in (a,b)}
    miss=canonical(input["incompleteVariantMissingExpectedCombo"])
    observed=[r for r in rs if r["combo"]!=miss]
    zero=input["zeroCompatibleFixture"]
    return dict(schema="asksolver-independent-range-oracle-golden/1",inputSha256=sha256((HERE/"range-input.json").read_bytes()).hexdigest(),
        denominator="actor reach times compatible opponent mass, exact fractions",
        wholeRangeMass=scale(rs),wholeRange=group_result(rs,rs),legalCoverage=legal_coverage,
        rows=[dict(combo=r["combo"],reach=r["reach"],opponentMass=r["opponentMass"],jointMass=r["jointMass"],
                   group=r["group"],classification=r["classification"],partial=r["partial"],
                   positive=r["jointMass"]>0) for r in rs],
        full=full,partial=partial,deferred=deferred,
        matched=dict(weightMethod="min-joint-mass",pairCount=len(matched),commonMass=common,
            pairs=[dict(front=a["combo"],back=b["combo"],commonMass=w,frontMass=a["jointMass"],backMass=b["jointMass"])
                   for a,b,w in matched],commonWeightedFrequencies=dict(front=shared[0],back=shared[1]),
            positiveUnmatched=[r["combo"] for g in groups[:2] for r in by[g] if r["jointMass"]>0 and r["combo"] not in matched_combos]),
        incomplete=dict(missingExpectedCombo=miss,fullMassKnownToOracle=scale(rs),observedMass=scale(observed),
            observedFraction=mean(scale(observed),scale(rs)),exact=False),
        zeroCompatible=[dict(combo=canonical(x["combo"]),opponentMass=w_for(x["combo"],x["reach"],zero["opponent"],zero["board"])[0],
                         jointMass=w_for(x["combo"],x["reach"],zero["opponent"],zero["board"])[1])
                         for x in zero["hero"]],
        drawCases=[dict(id=x["id"],combo=canonical(x["combo"]),facts=origin_and_current(x["combo"],x["flop"],x["current"]))
                   for x in input["drawCases"]])

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--freeze",action="store_true",help="initial golden review only; never use to pass a failing implementation")
    a=p.parse_args()
    value=fmt(golden(json.loads((HERE/"range-input.json").read_text(encoding="utf-8"))))
    expected=json.dumps(value,indent=2,ensure_ascii=False)+"\n"
    path=HERE/"range-golden.json"
    if a.freeze:path.write_bytes(expected.encode("utf-8"))
    else:
        assert path.read_bytes()==expected.encode("utf-8"),"Frozen oracle changed"
        print("Independent exact rational / card oracle matches frozen golden")

if __name__=="__main__":main()
