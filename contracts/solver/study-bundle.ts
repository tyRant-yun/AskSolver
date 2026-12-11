// Storage/adapter contract, deliberately independent of engine executable and UI.
import { z } from "zod";
import { generalPostflopPageSchema } from "./general-postflop.ts";
import { turnPathSchema } from "./turn.ts";

const card = z.string().regex(/^[2-9TJQKA][cdhs]$/);
const sha256 = z.string().regex(/^[a-f0-9]{64}$/);
const safeInt = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const chips = safeInt.max(1_000_000);
const seat = z.union([z.literal(0),z.literal(1)]);
const adapter = z.object({ id:z.string().regex(/^[a-z0-9][a-z0-9.-]{0,63}$/),version:z.string().min(1).max(80) }).strict();
const board = card.array().min(3).max(5).refine(cards=>new Set(cards).size===cards.length);
const combo = z.string().regex(/^(?:[2-9TJQKA][cdhs]){2}$/);
const ordinal = (c:string) => "23456789TJQKA".indexOf(c[0])*4+"cdhs".indexOf(c[1]);

export const studyObjectRef = z.object({ sha256,bytes:safeInt.positive() }).strict();
const hand = z.object({ combo, weight:z.number().finite().gt(0).max(1) }).strict();
const range = hand.array().min(1).max(1176);
export const studyGameSchema = z.object({
  format:z.literal("riverline-hu-game/1"), board, potCbb:chips.positive(), stackCbb:chips.positive(),
  minBetCbb:chips.positive(), rake:z.literal("none"), ranges:z.tuple([range,range]),
  tree:studyObjectRef,
}).strict().superRefine((v,ctx)=>{
  for(const [p,rows] of v.ranges.entries()){
    let previous=-1;
    for(const [i,row] of rows.entries()){
      const a=row.combo.slice(0,2), b=row.combo.slice(2);
      const key=ordinal(a)*52+ordinal(b);
      if(ordinal(a)>=ordinal(b)||v.board.includes(a)||v.board.includes(b)||key<=previous)
        ctx.addIssue({code:"custom",path:["ranges",p,i],message:"noncanonical, duplicate or board-blocked combo"});
      previous=key;
    }
  }
});
export type StudyGame=z.infer<typeof studyGameSchema>;

const action = z.discriminatedUnion("kind",[
  z.object({kind:z.literal("check"),child:safeInt}).strict(),
  z.object({kind:z.literal("fold"),child:safeInt}).strict(),
  z.object({kind:z.literal("call"),child:safeInt}).strict(),
  z.object({kind:z.literal("bet-to"),toCbb:chips.positive(),child:safeInt}).strict(),
  z.object({kind:z.literal("raise-to"),toCbb:chips.positive(),child:safeInt}).strict(),
]);
const loc = {node:safeInt,path:turnPathSchema};
export const studyTreeNodeSchema=z.discriminatedUnion("kind",[
  z.object({...loc, kind:z.literal("decision"),actor:seat,actions:action.array().min(1).max(16)}).strict(),
  z.object({...loc, kind:z.literal("chance"),
    deals:z.object({card,child:safeInt}).strict().array().min(1).max(49)}).strict()
    .refine(n=>new Set(n.deals.map(d=>d.card)).size===n.deals.length),
  z.object({...loc, kind:z.literal("terminal"),reason:z.enum(["fold","showdown"])}).strict(),
]);

export const studyManifestSchema = z.object({
  format:z.literal("riverline-hu-study/1"),
  producer:adapter,
  origin:z.discriminatedUnion("kind",[
    z.object({kind:z.literal("local-solver"),engineBuildSha256:sha256}).strict(),
    z.object({kind:z.literal("external-import"),sourceFormat:z.string().min(1).max(80),sourceSha256:sha256}).strict(),
  ]),
  outcome:z.literal("complete"),
  game:studyObjectRef,
  pageIndex:studyObjectRef,
  nodeCount:safeInt.positive(),
  pageSize:z.literal(100),
  metrics:z.literal("hu-cbb-current-node/1"),
  producerQuality:z.object({metric:z.literal("half-nashconv"),valueCbb:z.number().finite().nonnegative()}).strict().nullable(),
}).strict();
export type StudyManifest=z.infer<typeof studyManifestSchema>;

// Fixed keys are logical offsets, not platform paths. Implementations can cache
// an on-disk seek index while keeping the published JSONL interchange stable.
export const studyPageIndexEntrySchema = z.object({
  node:safeInt,player:seat,block:safeInt.max(11),chunk:studyObjectRef.extend({bytes:safeInt.positive().max(8*1024*1024)}).strict(),
  offset:safeInt,bytes:safeInt.positive().max(1_048_576),pageSha256:sha256,
}).strict().refine(x=>x.offset<=x.chunk.bytes-x.bytes, "page outside referenced chunk");
export type StudyPageIndexEntry=z.infer<typeof studyPageIndexEntrySchema>;

// A producer declaration never confers local trust. This reference contract
// validates the semantic shape of one page after its index/chunk are verified.
export function parseStudyPage(game:StudyGame, entry:StudyPageIndexEntry, rawNode:unknown, raw:unknown){
  const n=studyTreeNodeSchema.parse(rawNode);
  const page=generalPostflopPageSchema.parse(raw);
  if(n.node!==entry.node || JSON.stringify(n.path)!==JSON.stringify(page.path)
     || n.kind!==page.node.kind || page.node.terminal!==(n.kind==="terminal"))
    throw Error("study node and page disagree");
  const b=[...game.board,...page.path.flatMap(step=>step.kind==="deal"?[step.card]:[])];
  const equal=(a:readonly unknown[],b:readonly unknown[])=>a.length===b.length&&a.every((v,i)=>v===b[i]);
  if(page.player!==entry.player || new Set(b).size!==b.length || !equal(page.node.board,b)
      || !equal(page.counts,game.ranges.map(r=>r.length))) throw Error("study page identity mismatch");
  if(n.kind==="decision"){
    const labels=n.actions.map(x=>x.kind==="bet-to"?"Bet("+x.toCbb+")":x.kind==="raise-to"?"Raise("+x.toCbb+")":
      x.kind[0].toUpperCase()+x.kind.slice(1));
    if(page.node.player!==n.actor||!equal(labels,page.node.actions)||page.node.chanceCards.length)
      throw Error("study node actions disagree");
  } else if(page.node.player!==null||page.node.actions.length
      || (n.kind==="chance" ? !equal(n.deals.map(d=>d.card),page.node.chanceCards.map(d=>d.card)) : page.node.chanceCards.length!==0)){
    throw Error("study node children disagree");
  }
  const rows=game.ranges[page.player];
  const start=entry.block*100;
  if(start>=rows.length || page.rows.length!==Math.min(100,rows.length-start))
    throw Error("study page block incomplete");
  for(const [i,r] of page.rows.entries()){
    if(r.index!==start+i||r.combo!==rows[start+i].combo) throw Error("study page combo mismatch");
    if(r.equity<0||r.equity>1) throw Error("study page equity unit mismatch");
    const actor=page.node.kind==="decision" && page.node.player===page.player;
    if(!actor && (r.strategy!==null||r.actionEv!==null)) throw Error("nonacting seat has action values");
    if(actor && (r.strategy?.length!==page.node.actions.length||r.actionEv?.length!==page.node.actions.length
       || (r.compatibleMass>0 && Math.abs(r.strategy.reduce((s,x)=>s+x,0)-1)>1e-5)))
      throw Error("study page action width or frequencies invalid");
  }
  return page;
}
