import { z } from "zod";
import { studyCombo, studyDigest, studyNode, studyRange } from "../../contracts/solver/offline-study.ts";
import type { OfflineEvBreakdown } from "../../contracts/solver/offline-turn-source.ts";
import { studyContribution } from "./study-range-attribution.ts";

export const attributionProtocol = "fixed-policy-attribution/1";
export const policyAttribution = z.object({
  node: studyNode,
  seat: z.union([z.literal(0), z.literal(1)]),
  visitedNodes: z.number().int().positive().safe(),
  evaluation: z.object({
    archiveSha256: studyDigest, evaluatorSha256: studyDigest, method: z.literal(attributionProtocol),
  }).strict(),
  rows: z.array(z.object({
    combo: studyCombo,
    reach: z.number().positive().max(1.0000001),
    probabilities: z.array(z.number().min(0).max(1.0000001)).length(6),
    contributions: z.array(z.number().finite()).length(6),
    totalEv: z.number().finite(),
    nodeEv: z.number().finite(),
    parts: z.array(studyContribution).min(1),
  }).strict()).min(1).max(1326),
}).strict();

type Contribution = z.infer<typeof studyContribution>;
type ContributionResult = { totalEv:number; nodeEv:number; parts:Contribution[] };
type Attribution = z.infer<typeof policyAttribution>;

function check(ok: boolean): asserts ok {
  if (!ok) throw Object.assign(Error("Inconsistent policy attribution"), { code: "OFFLINE_ARCHIVE_INVALID" });
}
function sameEv(a:number, b:number) {
  check(Number.isFinite(a) && Number.isFinite(b) && Math.abs(a-b) <= .001 + Math.abs(b)*1e-5);
}
function sameMass(a:number, b:number) { check(Math.abs(a-b) <= 1e-7); }
function sum(values:number[]) { return values.reduce((a,b)=>a+b,0); }

// Check against independently read strategy rows. A conditional report cannot
// drop a positive hand and renormalize the rest, or conflate reach with mix.
export function projectAttribution(
  value:Attribution, strategy:z.infer<typeof studyRange>, op:string, combo:string|null,
): OfflineEvBreakdown | ContributionResult {
  const {seat,node,rows}=value;
  const root=strategy.node;
  const nodeEv=node.ev[seat];
  check(strategy.seat===seat && node.actor===seat && root.actor===seat && node.kind==="decision" &&
    node.gameId===root.gameId && node.path.join(".")===root.path.join(".") &&
    node.board.join()===root.board.join() && node.actions.join()===root.actions.join() &&
    node.potBb===root.potBb && node.valueStatus==="ready" && nodeEv!==null &&
    !!root.frequencies && !!node.frequencies && strategy.jointMass>0);
  sameMass(node.absoluteReach,root.absoluteReach);
  const positive=new Map(strategy.rows.filter(r=>r.jointMass>0).map(r=>[r.combo,r]));
  check(positive.size===rows.length);
  const parts=new Map<string,Contribution>();
  let picked:ContributionResult|undefined;
  for (const row of rows) {
    const fixed=positive.get(row.combo);
    check(!!fixed?.strategy && fixed.strategy.length===root.actions.length);
    positive.delete(row.combo);
    sameMass(row.reach,fixed.jointMass/strategy.jointMass);
    sameMass(sum(row.probabilities),1);
    sameEv(sum(row.contributions),row.totalEv);
    sameEv(row.totalEv,row.nodeEv);
    const seen=new Set<string>();
    const byAction=root.actions.map(()=>0);
    for (const part of row.parts) {
      const key=part.action+"-"+part.outcome;
      check(part.action<byAction.length && !seen.has(key) && part.probability>0);
      seen.add(key);
      byAction[part.action]+=part.probability;
      const range=parts.get(key)??{...part,ev:0,probability:0};
      range.probability+=part.probability*row.reach;
      range.ev+=part.ev*row.reach;
      parts.set(key,range);
    }
    byAction.forEach((p,index)=>sameMass(p,fixed.strategy![index]));
    sameEv(sum(row.parts.map(p=>p.ev)),row.totalEv);
    if (row.combo===combo) picked={parts:row.parts,totalEv:row.totalEv,nodeEv:row.nodeEv};
  }
  sameMass(sum(rows.map(r=>r.reach)),1);
  sameEv(sum(rows.map(r=>r.reach*r.totalEv)),nodeEv);
  const range=Array.from(parts.values()).sort((a,b)=>a.action-b.action||a.outcome.localeCompare(b.outcome));
  root.frequencies.forEach((f,index)=>{
    sameMass(node.frequencies![index],f);
    sameMass(sum(range.filter(p=>p.action===index).map(p=>p.probability)),f);
  });
  const totalEv=sum(range.map(p=>p.ev));
  sameEv(totalEv,nodeEv);
  if (op==="range-contributions" && combo===null) return {parts:range,totalEv,nodeEv};
  if (op==="ev-breakdown" && combo===null) return {nodeEv,
    rows:rows.map(({combo,reach,probabilities,contributions,totalEv})=>({combo,reach,probabilities,contributions,totalEv}))};
  if (op==="contributions" && picked) return picked;
  throw Object.assign(Error("Invalid contribution selection"), {code:"INVALID_PATH"});
}
