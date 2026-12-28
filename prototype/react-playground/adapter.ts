import { z } from "zod";
import { comboHand, comboKey } from "../../src/modules/analysis/workbench-data";
import { actionLabel, type ActionSizeContext } from "../../src/modules/analysis/action-label";
import type { ResultRow } from "../../src/modules/analysis/ResultViews";
import type { RangeDistributionSeries } from "../../src/modules/analysis/range-distribution";
import type { TurnPath } from "../../contracts/solver/turn";
import type { ProductLocale } from "../../contracts/product-locale";
declare const __SAMPLE_INDEX_SHA__: string;
export type CaseId = "astra";
export type NodePath = (number | string)[];
const card = z.string().regex(/^[2-9TJQKA][cdhs]$/);
const combo = z.string().regex(/^(?:[2-9TJQKA][cdhs]){2}$/);
const seat = z.union([z.literal(0),z.literal(1)]);
const fraction = z.number().min(0).max(1+1e-8);
const finite = z.number();
const pathSchema = z.array(z.union([z.number().int().nonnegative(),card]));
const action = z.string().regex(/^(?:check|fold|call|(?:bet-to|raise-to):\d+)$/);
const row = z.tuple([combo,z.number().nonnegative(),z.number().nonnegative(),fraction.nullable(),finite.nullable(),z.array(fraction).nullable(),z.array(finite.nullable()).nullable()]);
const state = z.object({studyId:z.string().regex(/^[0-9a-f]{64}$/),absoluteReach:fraction,ev:z.tuple([finite.nullable(),finite.nullable()]),eq:z.tuple([fraction.nullable(),fraction.nullable()]),frequencies:z.array(fraction).nullable(),rows:z.array(z.array(row)).max(2)});
const node = z.object({id:z.literal("astra"),key:z.string(),path:pathSchema,board:z.array(card).min(3).max(4),kind:z.enum(["decision","chance"]),actor:seat.nullable(),potBb:finite,actions:z.array(action),callCostBb:finite.nullable(),remainingStacksBb:z.tuple([finite,finite]),history:z.array(z.discriminatedUnion("kind",[
  z.object({kind:z.literal("action"),actor:seat,action,index:z.number().int().nonnegative()}),
  z.object({kind:z.literal("deal"),card}),
])),moves:z.array(z.object({toBb:finite.nullable(),addedBb:finite,allIn:z.boolean()})),original:state,cards:z.array(z.object({card,probability:fraction,frequencies:z.array(fraction)})).optional()});
const entry = z.object({file:z.string().regex(/^[a-z0-9-]+$/),path:pathSchema,sha256:z.string().regex(/^[0-9a-f]{64}$/)});
const sample = z.object({source:z.string().url(),archiveSha256:z.string().regex(/^[0-9a-f]{64}$/),paths:z.record(z.string().regex(/^[a-z0-9-]+$/),entry)});
const index = z.object({format:z.literal(2),version:z.literal("0.5.3"),product:z.string(),core:z.string(),weighting:z.literal("compatible-joint-reach"),cases:z.object({astra:sample})});
export type FixedNode = z.infer<typeof node>;
type Index = z.infer<typeof index>;
const same = (a:NodePath,b:NodePath) => JSON.stringify(a) === JSON.stringify(b);
const cache=new Map<string,Promise<unknown>>();
async function read(name:string,expected:string) {
  if (!/^[a-z0-9-]+\.json$/.test(name)) throw Error("Invalid sample name");
  const key=name+":"+expected;
  if(!cache.has(key)) {
    const task=(async()=>{
      const res=await fetch(new URL((document.documentElement?.dataset.samples??"./samples/")+name,document.baseURI),{mode:"same-origin",redirect:"error"});
      if(!res.ok)throw Error("Sample unavailable");
      const bytes=await res.arrayBuffer();
      const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");
      if(hash!==expected)throw Error("Sample integrity mismatch");
      return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
    })();
    cache.set(key,task);void task.catch(()=>cache.delete(key));
  }
  return cache.get(key);
}
export async function readIndex():Promise<Index> {
  const raw = await read("index.json",__SAMPLE_INDEX_SHA__) as Record<string,unknown>;
  return index.parse(raw);
}
export function availableKey(meta:Index,id:CaseId,path:NodePath) {
  return Object.entries(meta.cases[id].paths).find(([,entry])=>same(path,entry.path))?.[0];
}
export function hasChild(meta:Index,id:CaseId,path:NodePath,step:number|string) {
  return availableKey(meta,id,[...path,step])!==undefined;
}
export async function readNode(meta:Index,id:CaseId,path:NodePath):Promise<FixedNode> {
  const key=availableKey(meta,id,path);
  if(!key)throw Error("No exported node");
  const expected=meta.cases[id].paths[key];
  const pack=await read(id+"-"+expected.file+".json",expected.sha256) as Record<string,unknown>;
  const parsed=node.parse(pack[key]);
  if(parsed.board.length>4||parsed.original.studyId!==meta.cases[id].archiveSha256)throw Error("Unexpected study or street");
  if(parsed.id!==id||parsed.key!==key||!same(path,parsed.path)||!same(parsed.history.map(h=>h.kind==="deal"?h.card:h.index),path)||parsed.actions.length!==parsed.moves.length)throw Error("Archive path mismatch");
  if(parsed.kind==="decision" && (parsed.actor===null || parsed.original.rows.length!==2))throw Error("Decision seat mismatch");
  for(const state of [parsed.original]) {
    if(parsed.kind!=="decision")continue;
    const masses=state.rows.map(rows=>rows.reduce((sum,r)=>sum+r[2],0));
    if(masses.some(m=>!Number.isFinite(m)||m<0)||Math.abs(masses[0]-masses[1])>1e-6*Math.max(1,masses[0],masses[1]))throw Error("Joint reach mismatch");
    for(const [p,rows] of state.rows.entries()){
      const unique = new Set<string>();
      for(const r of rows){
        const key=comboKey(r[0]); if(unique.has(key)||r[0].slice(0,2)===r[0].slice(2))throw Error("Duplicate combo");
        unique.add(key);
        if(parsed.actor===p&&r[2]>0&&(r[5]?.length!==parsed.actions.length||r[6]?.length!==parsed.actions.length))throw Error("Action shape mismatch");
        if(p!==parsed.actor&&r[5]!==null)throw Error("Nonactor strategy was not exported");
      }
    }
  }
  return parsed;
}
export function rowsFor(node:FixedNode,player:0|1):ResultRow[] {
  const source=node.original;
  const rows=source.rows[player]??[];const mass=rows.reduce((sum,r)=>sum+r[2],0);
  return rows.map(([combo,reach,joint,equity,ev,allocation,values])=>({
    combo,hand:comboHand(combo),ownReachWeight:reach,compatibleMass:reach>0?joint/reach:undefined,
    conditionalProbability:mass>0?joint/mass:null, equity,evBb:ev,allocation,
    actionEvBb:values?.every(v=>v!==null)?values as number[]:null,
    availability:joint<=0?"unreachable":node.actor===player?"available":"not-actor",
  }));
}
export function seriesFor(node:FixedNode):[RangeDistributionSeries,RangeDistributionSeries] {
  return [{label:"OOP",rows:rowsFor(node,0)},{label:"IP",rows:rowsFor(node,1)}];
}
export function actionsFor(node:FixedNode) {return node.actions.map((raw,i)=>{
  const [name,value]=raw.split(":");
  if(name==="check")return "Check"; if(name==="call")return "Call"; if(name==="fold")return "Fold";
  return (node.moves[i].allIn?"AllIn":name==="bet-to"?"Bet":"Raise")+"("+value+")";
})}
export function sizeContext(node:FixedNode):ActionSizeContext {
  let invested:[number,number]=[0,0];
  for(const step of node.history) {
    if(step.kind==="deal"){invested=[0,0];continue;}
    if(step.action==="call")invested[step.actor]=invested[1-step.actor];
    else if(step.action.includes(":"))invested[step.actor]=Number(step.action.split(":")[1])/100;
  }
  if(node.actor!==null&&node.callCostBb!==null&&Math.abs(Math.max(0,invested[1-node.actor]-invested[node.actor])-node.callCostBb)>1e-6)throw Error("Action ledger mismatch");
  return {actor:node.actor,potBb:node.potBb,investedBb:invested,bigBlind:100};
}
export const typedPath=(path:NodePath):TurnPath=>path.map(x=>typeof x==="number"?{kind:"action",index:x}:{kind:"deal",card:x});
export async function labelsFor(meta:Index,node:FixedNode,locale:ProductLocale){
  return Promise.all(node.history.map(async(step,depth)=>{
    if(step.kind==="deal")return step.card;
    const parent=await readNode(meta,node.id,node.path.slice(0,depth));
    return (step.actor===0?"OOP ":"IP ")+actionLabel(actionsFor(parent)[step.index],sizeContext(parent),locale);
  }));
}
