import { z } from "zod";
import { studyCombo } from "../../contracts/solver/offline-study.ts";

const six = z.array(z.number()).length(6);
const attributed = z.discriminatedUnion("coverage", [
  z.object({
    combo: studyCombo,
    coverage: z.literal("available"),
    probabilities: six,
    contributions: six,
    nodeEv: z.number(),
    totalEv: z.number(),
    reach: z.number(),
    event: z.number(),
  }),
  z.object({
    combo: studyCombo,
    coverage: z.literal("zero-reach"),
    probabilities: z.null(),
    contributions: z.null(),
  }),
]);

export const terminalAttributionResult = z.union([
  z.object({ error: z.enum(["limit", "mass", "ev", "empty"]) }),
  z.object({
    visitedNodes: z.number().int().positive(),
    rows: z.array(attributed).min(1).max(1326),
  }),
]);

// Executed only in the isolated, source-verified Study reader. Work is bounded
// by a node count, not the size of the entire archive. No policy is modified.
export const attributeTerminals = `
# Aggregate the verified S2 terminal reports. The reader is pinned to the
# worker revision and is the only source of joint weights and payouts.
def attribute(db, route, opts):
    from cuda.worker import game
    from math import fsum, isfinite
    seat=opts["player"]
    limit=opts["limit"]
    index=opts.get("actionIndex")
    cards=opts.get("riverCards",[])
    path=tuple(route)
    root=db._report(path)
    position=root.position
    board=position.board
    if len(board)<4 or root.summary["kind"]=="terminal":
        raise ValueError("expected a nonterminal turn or river")
    if cards and (len(board)!=4 or len(set(cards))!=len(cards) or set(board).intersection(cards)):
        raise ValueError("invalid river filter")
    if index is not None and (root.summary["actor"]!=seat or index>=len(root.summary["actions"])):
        raise ValueError("invalid action filter")
    hands=db._game.hands[seat]
    width=len(hands)
    offset=db._game.widths[0] if seat else 0
    probs=[[0.]*6 for _ in hands]
    parts=[[0.]*6 for _ in hands]
    visited=0
    # State records actions since the requested node, including a fixed first action.
    stack=[(path,3,False,None)]
    while stack:
        here,bucket,opponent_acted,folder=stack.pop()
        visited+=1
        if visited>limit:
            return {"error":"limit"}
        p=db._position(here)
        if not any(p.reach[seat]):
            continue
        n=db._node(p.index)
        if n.kind=="d":
            for i,(move,_) in enumerate(n.edges):
                if here==path and index is not None and i!=index: continue
                fold=move==-2
                if fold and cards and len(p.board)==4: continue
                next_bucket=bucket
                if n.seat==seat:
                    if move>0: next_bucket=5
                    elif move==-1: next_bucket=max(bucket,4)
                stack.append((here+(i,),next_bucket,opponent_acted or (not fold and n.seat!=seat),n.seat if fold else None))
        elif n.kind=="c":
            if len(p.board)!=4: raise ValueError("unexpected chance")
            for card in cards or game.DECK:
                if card not in p.board:
                    stack.append((here+(card,),bucket,opponent_acted,None))
        else:
            if cards and len(p.board)!=5: continue
            k=bucket if folder is None else 0 if folder==seat else 2 if opponent_acted else 1
            terminal=db._report(here)
            # Each private pair removes four cards, leaving 44 legal rivers.
            divisor=44 if len(p.board)>len(board) else 1
            delta=(p.paid[seat]-position.paid[seat])/100
            for j,mass in enumerate(terminal.joint[seat]):
                if mass<=0: continue
                mass/=divisor
                probs[j][k]+=mass
                parts[j][k]+=mass*(terminal.values[offset+j]-delta)
    action_ev=db._action_ev(position.group,position.index) if index is not None else None
    rows=[]
    total=fsum(root.joint[seat])
    for j,combo in enumerate(hands):
        base=root.joint[seat][j]
        weight=fsum(probs[j])
        expected=base*(position.mix[j][index] if base and index is not None else 1)
        if not cards and abs(weight-expected)>1e-7*expected:
            return {"error":"mass"}
        if cards and weight>expected*min(1,len(cards)/44)*(1+1e-7):
            return {"error":"mass"}
        if not weight:
            if not cards and index is None and not db._game.masks[seat][j]&position.dead:
                rows.append(dict(combo=combo,coverage="zero-reach",probabilities=None,contributions=None))
            continue
        ref=root.values[offset+j] if cards or index is None else action_ev[index*width+j]
        probabilities=[q/weight for q in probs[j]]
        contributions=[ev/weight for ev in parts[j]]
        value=fsum(contributions)
        if not isfinite(value) or (not cards and abs(value-ref)>0.001+abs(ref)*1e-5):
            return {"error":"ev"}
        rows.append(dict(combo=combo,coverage="available",probabilities=probabilities,contributions=contributions,totalEv=value,nodeEv=ref,event=weight/base,reach=weight/total))
    if not rows: return {"error":"empty"}
    return dict(rows=rows,visitedNodes=visited)
`;

export const aggregateTerminals =
  attributeTerminals +
  `
from study.stream_reader import StreamStudy
with StreamStudy(sys.argv[2],sys.argv[3]) as db:
    path=json.loads(sys.argv[4])
    opts=json.loads(sys.argv[5])
    result=attribute(db,path,opts)
    print(json.dumps(dict(source=db.meta["provenance"],node=db.summary(path),result=result),allow_nan=False))
`;
