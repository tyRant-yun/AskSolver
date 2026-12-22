import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { z } from "zod";
import { studyNode } from "../../contracts/solver/offline-study.ts";
import type { StudyReader } from "./offline-study-reader.ts";
import { verifySources, type StudyHost } from "./resident-evaluation.ts";
import {
  attributeTerminals,
  terminalAttributionResult,
} from "./resident-attribution.ts";

export const studyContribution = z.object({
  action: z.number().int().nonnegative(),
  outcome: z.enum(["fold", "opponentFold", "showdown"]),
  probability: z.number().min(0).max(1.00001),
  ev: z.number(),
});

// One terminal walk for the whole range. Summing terminal joint masses
// before normalizing is equivalent to weighting each combo by its root mass.
const project = `
import json, sys
from collections import defaultdict
from math import fsum
sys.path.insert(0, sys.argv[1])
from cuda.worker.game import DECK
from study.store import open_study
from study.reports import node as report_node

path=tuple(json.loads(sys.argv[4]))
seat=int(sys.argv[5])
with open_study(sys.argv[2],sys.argv[3]) as db:
    root=db._report(path)
    position=root.position
    node=root.summary
    base=fsum(root.joint[seat])
    if node["kind"]!="decision" or node["actor"]!=seat or len(position.board)<4 or base<=0:
        raise ValueError("expected reached turn or river decision")
    offset=db._game.widths[0] if seat else 0
    width=db._game.widths[seat]
    stack=[(path,None,None)]
    weights=defaultdict(float)
    values=defaultdict(float)
    visited=0
    while stack:
        here,first,folder=stack.pop()
        visited+=1
        if visited>50000:
            raise ValueError("attribution node budget exceeded")
        current=db._position(here)
        physical=db._node(current.index)
        if not any(current.reach[seat]):
            continue
        if physical.kind=="d":
            for index,(move,_) in enumerate(physical.edges):
                stack.append((here+(index,), index if first is None else first,
                              physical.seat if move == -2 else None))
        elif physical.kind=="c":
            if len(current.board)!=4:
                raise ValueError("expected river deal")
            stack.extend((here+(card,),first,None) for card in DECK if card not in current.board)
        else:
            terminal=db._report(here)
            divisor=44 if len(current.board)>len(position.board) else 1
            delta=(current.paid[seat]-position.paid[seat])/100
            outcome="showdown" if folder is None else "fold" if folder==seat else "opponentFold"
            weight=terminal.joint[seat]
            payouts=terminal.values[offset:offset+width]
            weights[first,outcome]+=fsum(weight)/divisor
            values[first,outcome]+=fsum(m*(v-delta) for m,v in zip(weight,payouts) if m>0)/divisor
    if abs(fsum(weights.values())/base-1)>1e-7:
        raise ValueError("terminal reach mismatch")
    parts=[dict(action=a,outcome=k,probability=w/base,ev=values[a,k]/base)
           for (a,k),w in weights.items()]
    print(json.dumps(dict(node=report_node(db,path),parts=parts), allow_nan=False))
`;

const run = promisify(execFile);
const breakdownLimit = 50000;
const breakdown = z.object({
  node: studyNode,
  result: terminalAttributionResult,
});
const breakdownProject =
  `
import json, sys
sys.path.insert(0, sys.argv[1])
from study.store import open_study
from study.reports import node as report_node
` +
  attributeTerminals +
  `
path=tuple(json.loads(sys.argv[4]))
seat=int(sys.argv[5])
with open_study(sys.argv[2],sys.argv[3]) as db:
    node=report_node(db,path)
    if node["kind"]!="decision" or node["actor"]!=seat:
        raise ValueError("expected acting player")
    result=attribute(db,path,dict(player=seat,limit=${breakdownLimit}))
    print(json.dumps(dict(node=node,result=result),allow_nan=False,separators=(",",":")))
`;

export async function readStudyEvBreakdown(
  host: StudyHost & { compact?: true },
  entry: StudyReader["entry"],
  path: (string | number)[],
  seat: 0 | 1,
  signal?: AbortSignal,
) {
  if (!host.compact) await verifySources(host.evaluationRoot);
  const { stdout } = await run(
    host.python,
    [
      "-I",
      "-B",
      "-c",
      breakdownProject,
      host.evaluationRoot,
      entry.archive,
      entry.manifestSha256,
      JSON.stringify(path),
      String(seat),
    ],
    { windowsHide: true, signal, timeout: 45000, maxBuffer: 1024 * 1024 },
  );
  return breakdown.parse(JSON.parse(stdout));
}

const result = z.object({
  node: studyNode,
  parts: z.array(studyContribution).min(1),
});

export async function readStudyRangeAttribution(
  host: StudyHost & { compact?: true },
  entry: StudyReader["entry"],
  path: (string | number)[],
  seat: 0 | 1,
  signal?: AbortSignal,
) {
  if (!host.compact) await verifySources(host.evaluationRoot);
  const { stdout } = await run(
    host.python,
    [
      "-I",
      "-B",
      "-c",
      project,
      host.evaluationRoot,
      entry.archive,
      entry.manifestSha256,
      JSON.stringify(path),
      String(seat),
    ],
    { windowsHide: true, signal, timeout: 45000, maxBuffer: 65536 },
  );
  return result.parse(JSON.parse(stdout));
}
