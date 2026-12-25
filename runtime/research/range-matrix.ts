import {createHash} from "node:crypto";
import type {StudyNode,StudyRow} from "../../contracts/solver/offline-study.ts";
import {canonicalNodeTarget,harnessVersion,harnessNodeIdentity,harnessDenominatorValues,type HarnessNodeIdentity,type MetricNumber,type EvidenceProof} from "../../contracts/research-harness.ts";
import {rangeAnalyzeQuery,rangeAnalyzeResult,rangeContrastQuery,rangeContrastResult,groupEvidence,type RangeAnalyzeQuery,type RangeContrastQuery,type RangeFilter,type RangeAnalyzeResult,type RangeContrastResult} from "../../contracts/research-matrix.ts";
import {classifyCombo,madeLabels,drawLabels} from "../../src/modules/analysis/hand-classification.ts";
import {comboKey,comboHand} from "../../src/modules/analysis/workbench-data.ts";
import {problem} from "./observe.ts";

export const rangeClassificationVersion="workbench-card-geometry/1";
type CoverageQuality=EvidenceProof["sourceQuality"];
type Query=RangeAnalyzeQuery|RangeContrastQuery;
type Report={node:StudyNode;seat:0|1;jointMass:number;rows:StudyRow[]};
type Observation=StudyNode & {studyId:string;harnessIdentity?:HarnessNodeIdentity;sourceLineReach:number|null;harnessSourceQuality?:"not-evaluated";assessment?:{targetMet?:boolean|null;audited?:boolean;scoreSource?:string|null}|null};
export type RangeRead=(studyId:string,path:StudyNode["path"],seat:0|1,includeLedger?:boolean,includeValues?:boolean,signal?:AbortSignal)=>Promise<{observation:Observation;report?:Report}>;
export type RangeSnapshot={identity:HarnessNodeIdentity;report:Report;sourceQuality:CoverageQuality;rootRelativeReach:number;sourceLineReach:number|null;reads:number;cache:"read"|"verified-reuse"};
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const invalid=()=>problem("OFFLINE_ARCHIVE_INVALID","Archived range cannot prove consistent physical rows, weights or action menu.");
const mismatch=()=>problem("EVIDENCE_MISMATCH","Range receipt does not match the requested physical position.");
const deck=[..."AKQJT98765432"].flatMap(r=>[..."cdhs"].map(s=>r+s));
const combos=deck.flatMap((a,i)=>deck.slice(i+1).map(b=>comboKey(a+b))).sort();
const comboSet=new Set(combos);
const close=(a:number,b:number)=>((a===0)===(b===0))&&Math.abs(a-b)<=Math.max(Math.abs(a),Math.abs(b))*1e-7;
const nonnegative=(n:number)=>Number.isFinite(n)&&n>=0;
const prob=(n:number)=>Number.isFinite(n)&&n>=0&&n<=1+1e-9;
const share=(n:number)=>{if(!prob(n))throw invalid();return Math.min(n,1);};

export function canonicalMatrixQuery(q:Query){
 // Normalize parsed object ordering, optional default flags, and combo ordering.
 // Group and filter array ordering remains semantically significant for the proof.
 const parsed="groups" in q?rangeAnalyzeQuery.parse(q):rangeContrastQuery.parse(q);
 return {...parsed,includeValues:parsed.includeValues??false,sampleLimit:parsed.sampleLimit??4};
}
export function matrixQuerySha(q:Query):string{
 const normalize=(v:unknown):unknown=>Array.isArray(v)?v.map(normalize):v&&typeof v==="object"?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,x])=>[k,normalize(x)])):v;
 return createHash("sha256").update(JSON.stringify(normalize(canonicalMatrixQuery(q)))).digest("hex");
}
const abortGuard=(signal?:AbortSignal)=>{if(signal?.aborted)throw problem("INFORMATION_RESTRICTED","Range read cancelled.");};

export async function readRangeSnapshot(q:Query,read:RangeRead,guard=()=>{},signal?:AbortSignal):Promise<RangeSnapshot>{
 canonicalNodeTarget.parse({studyId:q.studyId,path:q.path,seat:q.seat});
 guard();abortGuard(signal);
 const {observation:n,report}=await read(q.studyId,q.path,q.seat,false,q.includeValues===true,signal);
 guard();abortGuard(signal);
 const identity=harnessNodeIdentity.safeParse(n.harnessIdentity);
 if(!identity.success||!report)throw mismatch();
 const i=identity.data;
 if(i.studyId!==q.studyId||i.seat!==q.seat||!same(i.path,q.path)||n.studyId!==i.studyId||
    n.gameId!==i.gameId||!same(n.path,i.path)||!same(n.board,i.board)||n.kind!==i.kind||n.actor!==i.actor||!same(n.actions,i.actions)||
    report.seat!==i.seat||report.node.gameId!==i.gameId||!same(report.node.path,i.path)||
    !same(report.node.board,i.board)||report.node.kind!==i.kind||report.node.actor!==i.actor||!same(report.node.actions,i.actions)||
    report.node.potBb!==n.potBb||report.node.absoluteReach!==n.absoluteReach)throw mismatch();
 if(i.archiveKind==="policy-lossless-1"&&(q.includeValues===true?i.valueAvailability!=="fixed-policy-ready":i.valueAvailability!=="deferred"))throw mismatch();
 if(q.includeValues===true&&i.valueAvailability==="stored-deferred")throw mismatch();
 const quality=n.assessment;
 return {identity:i,report,sourceQuality:n.harnessSourceQuality??(quality?.audited&&quality.scoreSource!=="training"&&quality.targetMet!=null?quality.targetMet?"met":"unmet":"unknown"),
  rootRelativeReach:share(n.absoluteReach),sourceLineReach:n.sourceLineReach==null?null:share(n.sourceLineReach),reads:1,cache:"read"};
}

type Member={combo:string;blocked:boolean;row?:StudyRow;made:string|null};
type Class=NonNullable<ReturnType<typeof classifyCombo>>;
type Geometry={current:Class|null;flop:Class|null};
const made=(v:Class|null)=>v?["high-card","pair","two-pair","trips","straight","flush","full-house","quads","straight-flush"][madeLabels.indexOf(v.made)]:null;
const isGeometry=(p:RangeFilter["allOf"][number])=>["flush-draw","straight-draw","made"].includes(p.kind);

function matchFilter(filter:RangeFilter,combo:string,board:string[],geometry:()=>Geometry,blocked:boolean){
 const hole=combo.match(/../g)!;
 return filter.allOf.every(p=>{
   if(p.kind==="hand-class")return p.hands.includes(comboHand(combo));
   if(p.kind==="combos")return p.combos.some(c=>comboKey(c)===combo);
   if(p.kind==="contains-card")return hole.includes(p.card);
   // Geometry is defined only for currently legal holdings.
   if(blocked)return false;
   const g=geometry(),at=p.street==="current"?g.current:g.flop,cards=p.street==="current"?board:board.slice(0,3);
   if(!at)return false;
   const category=made(at);
   if(p.kind==="made")return category===p.made;
   if(p.kind==="straight-draw"){
     const direct=at.draws.includes(drawLabels[1])||at.draws.includes(drawLabels[2]),backdoor=cards.length===3&&at.draws.includes(drawLabels[5]);
     const complete=category==="straight"||category==="straight-flush";
     return p.draw==="direct"?direct:p.draw==="backdoor"?backdoor:p.draw==="made-straight"?complete:!direct&&!backdoor&&!complete;
   }
   const suits=p.suit?[p.suit]:[..."cdhs"];
   const matchesSuit=(s:string)=>{
     const own=hole.filter(c=>c[1]===s).length,total=own+cards.filter(c=>c[1]===s).length;
     if(p.privateCards!==undefined&&p.privateCards!==own)return false;
     const direct=cards.length<5&&total===4&&at.draws.includes(drawLabels[0]);
     // Match workbench backdoor definition: three same-suit cards, private contribution, not an already-direct FD.
     const backdoor=cards.length===3&&total===3&&own>0&&!at.draws.includes(drawLabels[0]);
     const complete=total>=5;
     return p.draw==="direct"?direct:p.draw==="backdoor"?backdoor:p.draw==="made-flush"?complete:!direct&&!backdoor&&!complete;
   };
   return p.draw==="none"?suits.every(matchesSuit):suits.some(matchesSuit);
 });
}

function prepare(snapshot:RangeSnapshot,guard:()=>void){
 const {identity:i,report:r}=snapshot,rows=new Map<string,StudyRow>();
 if(r.seat!==i.seat||r.node.gameId!==i.gameId||!same(r.node.path,i.path)||!same(r.node.board,i.board)||r.node.kind!==i.kind||r.node.actor!==i.actor||!same(r.node.actions,i.actions))throw mismatch();
 const acting=i.kind==="decision"&&i.actor===i.seat,board=new Set(i.board);
 if(!Number.isFinite(r.jointMass)||r.jointMass<0)throw invalid();
 for(const row of r.rows){
   const key=comboKey(row.combo),physBlocked=key.match(/../g)?.some(c=>board.has(c));
   if(!comboSet.has(key)||rows.has(key)||!!physBlocked!==row.blocked||comboHand(key)!==row.handClass||
      ![row.reach,row.opponentMass,row.jointMass].every(nonnegative)||!close(row.reach*row.opponentMass,row.jointMass)||
      (row.blocked&&row.jointMass!==0))throw invalid();
   const live=row.jointMass>0;
   if(acting&&live&&(!row.strategy||row.strategy.length!==i.actions.length||!row.strategy.every(prob)||!close(row.strategy.reduce((a,b)=>a+b,0),1)))throw invalid();
   if(!acting&&(row.strategy!==null||row.actionEv!==null))throw invalid();
   if(row.actionEv!==null&&(row.actionEv.length!==i.actions.length||row.actionEv.some(v=>v!==null&&!Number.isFinite(v))))throw invalid();
   if(row.eq!==null&&!prob(row.eq)||row.ev!==null&&!Number.isFinite(row.ev))throw invalid();
   if(["deferred","stored-deferred"].includes(i.valueAvailability)&&[row.ev,row.eq,row.eqr,row.actionEv,row.bestEvBb,row.actionLossBb,row.strategyLossBb].some(v=>v!==null))throw invalid();
   rows.set(key,row);
 }
 if(!close([...rows.values()].reduce((s,r)=>s+r.jointMass,0),r.jointMass))throw invalid();
 const geometry=new Map<string,Geometry>();
 const getGeo=(combo:string)=>{
   let info=geometry.get(combo);
   if(!info){const current=classifyCombo(combo,i.board);info={current,flop:i.board.length===3?current:classifyCombo(combo,i.board.slice(0,3))};geometry.set(combo,info);}
   return info;
 };
 function members(filter:RangeFilter,includeMade=false):Member[]{
   const result:Member[]=[];
   const geo=filter.allOf.some(isGeometry);
   for(const [index,combo] of combos.entries()){
     if((index&127)===0)guard();
     const blocked=combo.match(/../g)!.some(c=>board.has(c));
     if(geo&&blocked)continue;
     if(matchFilter(filter,combo,i.board,()=>getGeo(combo),blocked)){
       const row=rows.get(combo);
       result.push({combo,blocked,row,made:blocked||!includeMade?null:made(getGeo(combo).current)});
     }
   }
   return result;
 }
 return {members,acting};
}
/** Validate the actual archive rows before cache publication. Missing legal rows are never a complete raw domain. */
export function validateRangeSnapshot(snapshot:RangeSnapshot,guard=()=>{}){
 prepare(snapshot,guard);
 const remaining=52-snapshot.identity.board.length;
 return {complete:snapshot.report.rows.filter(row=>!row.blocked).length===remaining*(remaining-1)/2};
}
const absent:MetricNumber={state:"absent",value:null};
const deferred:MetricNumber={state:"deferred",value:null};
const ready=(value:number):MetricNumber=>({state:"ready",value});
const weight=(m:Member)=>m.row?.jointMass??0;
const positive=(m:Member)=>weight(m)>0;
const actionP=(m:Member,index:number)=>m.row!.strategy![index];
const numeric=(m:Member,read:(r:StudyRow)=>number|null)=>m.row?read(m.row):null;
function weightedMean(snapshot:RangeSnapshot,items:Member[],weights:(m:Member)=>number,read:(r:StudyRow)=>number|null,isValue:boolean,isFraction=false):MetricNumber{
 const selected=items.filter(m=>weights(m)>0),total=selected.reduce((sum,m)=>sum+weights(m),0);
 if(total===0)return absent;
 if(isValue&&["deferred","stored-deferred"].includes(snapshot.identity.valueAvailability))return deferred;
 if(isValue&&["absent","error"].includes(snapshot.identity.valueAvailability))return absent;
 const values=selected.map(m=>numeric(m,read));
 if(values.some(v=>v===null||!Number.isFinite(v)))return absent;
 const value=selected.reduce((n,m,j)=>n+weights(m)*values[j]!,0)/total;
 return ready(isFraction?share(value):value);
}
function group(snapshot:RangeSnapshot,request:{id:string;filter:RangeFilter},members:Member[],sampleLimit:number,acting:boolean){
 const {report:r,identity:i}=snapshot;
 const live=members.filter(positive),w=live.reduce((sum,m)=>sum+weight(m),0);
 const blocked=members.filter(m=>m.blocked).length,legal=members.length-blocked;
 const archived=members.filter(m=>!m.blocked&&m.row).length;
 const coverage={physical:members.length,boardBlocked:blocked,legal,archivedLegal:archived,absentLegal:legal-archived,positive:live.length,zeroReach:archived-live.length,
  completeness:legal===archived?"exact" as const:"incomplete" as const,jointMass:w,observedRangeJointMass:r.jointMass};
 const actions=acting?i.actions.map((action,index)=>{
   const selected=live.reduce((s,m)=>s+weight(m)*actionP(m,index),0);
   return {action,conditionalFrequency:w>0?ready(share(selected/w)):absent,observedRangeContribution:r.jointMass>0&&(w>0||coverage.absentLegal===0)?ready(share(selected/r.jointMass)):absent,selectedJointMass:selected,
    fixedActionEvBb:weightedMean(snapshot,live,weight,row=>row.actionEv?.[index]??null,true),
    selectionConditionedEvBb:weightedMean(snapshot,live,m=>weight(m)*actionP(m,index),row=>row.actionEv?.[index]??null,true)};
 }):[];
 // Deterministic, bounded representative samples: high-weight, smallest positive, then one distinct physical availability class.
 const descending=[...live].sort((a,b)=>weight(b)-weight(a)||a.combo.localeCompare(b.combo,"en"));
 const samples:Member[]=[];
 const add=(m?:Member)=>{if(m&&!samples.includes(m)&&samples.length<sampleLimit)samples.push(m);};
 add(descending[0]);add(descending.at(-1));
 add(members.find(m=>!m.blocked&&m.row&&weight(m)===0));
 add(members.find(m=>m.blocked));add(members.find(m=>!m.blocked&&!m.row));
 for(const m of descending)add(m);
 return groupEvidence.parse({id:request.id,filter:request.filter,coverage,
   share:r.jointMass>0&&(w>0||coverage.absentLegal===0)?ready(share(w/r.jointMass)):absent,evBb:weightedMean(snapshot,live,weight,row=>row.ev,true),
   equity:weightedMean(snapshot,live,weight,row=>row.eq,true,true),actions,
   samples:samples.map(m=>({combo:m.combo,availability:m.blocked?"blocked":!m.row?"absent":!positive(m)?"zero-reach":i.kind!=="decision"?"non-decision":!acting?"not-actor":"available",
     jointMass:!m.blocked&&!m.row?null:weight(m),equity:weightedMean(snapshot,[m],weight,r=>r.eq,true,true),evBb:weightedMean(snapshot,[m],weight,r=>r.ev,true),
     frequencies:positive(m)&&acting?m.row!.strategy:null}))});
}
function proof(snapshot:RangeSnapshot,q:Query,groups:ReturnType<typeof group>[]):EvidenceProof{
 return {identity:snapshot.identity,querySha256:matrixQuerySha(q),projection:groups.some(g=>g.coverage.completeness==="incomplete")?"incomplete":"exact",
  classificationVersion:rangeClassificationVersion,denominators:harnessDenominatorValues,sourceQuality:snapshot.sourceQuality,reads:snapshot.reads,cache:snapshot.cache};
}
function assertSnapshotTarget(q:Query,snapshot:RangeSnapshot){const i=snapshot.identity;if(q.studyId!==i.studyId||q.seat!==i.seat||!same(q.path,i.path)||i.archiveKind==="policy-lossless-1"&&(q.includeValues===true?i.valueAvailability!=="fixed-policy-ready":i.valueAvailability!=="deferred")||q.includeValues===true&&i.valueAvailability==="stored-deferred")throw mismatch();}
function bounded<T>(result:T):T{if(Buffer.byteLength(JSON.stringify(result),"utf8")>64*1024)throw problem("RESOURCE_LIMIT","Matrix projection exceeds 64 KiB; request fewer groups or representative samples.");return result;}
const base=(snapshot:RangeSnapshot)=>({version:harnessVersion,rootRelativeReach:snapshot.rootRelativeReach,sourceLineReach:snapshot.sourceLineReach});
export function analyzeRange(raw:RangeAnalyzeQuery,snapshot:RangeSnapshot,guard=()=>{}):RangeAnalyzeResult{
 const q=rangeAnalyzeQuery.parse(raw);assertSnapshotTarget(q,snapshot);const p=prepare(snapshot,guard);
 const groups=q.groups.map(g=>group(snapshot,g,p.members(g.filter),q.sampleLimit??4,p.acting));
 guard();return bounded(rangeAnalyzeResult.parse({...base(snapshot),proof:proof(snapshot,q,groups),groups}));
}
const rankKey=(m:Member)=>m.combo.match(/../g)!.map(c=>c[0]).sort().join("");
export function contrastRange(raw:RangeContrastQuery,snapshot:RangeSnapshot,guard=()=>{}):RangeContrastResult{
 const q=rangeContrastQuery.parse(raw);assertSnapshotTarget(q,snapshot);const p=prepare(snapshot,guard);
 const l=p.members(q.left.filter,q.match==="same-ranks-and-current-made"),r=p.members(q.right.filter,q.match==="same-ranks-and-current-made"),left=group(snapshot,q.left,l,q.sampleLimit??4,p.acting),right=group(snapshot,q.right,r,q.sampleLimit??4,p.acting);
 const ll=l.filter(positive),rr=r.filter(positive);
 const pairs:[Member,Member][]=[];
 const key=(m:Member)=>rankKey(m)+(q.match==="same-ranks-and-current-made"?"/"+m.made:"");
 if(q.match!=="none"){
   // Never pair one physical combo with itself if filters overlap.
   const common=new Set(ll.map(m=>m.combo).filter(combo=>rr.some(m=>m.combo===combo)));
   const available=rr.filter(m=>!common.has(m.combo)).sort((a,b)=>a.combo.localeCompare(b.combo,"en"));
   for(const item of ll.filter(m=>!common.has(m.combo)).sort((a,b)=>a.combo.localeCompare(b.combo,"en"))){
     const index=available.findIndex(other=>other.combo!==item.combo&&key(other)===key(item));
     if(index>=0)pairs.push([item,available.splice(index,1)[0]]);
   }
 }
 const weights=pairs.map(([a,b])=>q.matchedWeight==="common-min"?[Math.min(weight(a),weight(b)),Math.min(weight(a),weight(b))]:[weight(a),weight(b)]);
 const lm=weights.reduce((n,w)=>n+w[0],0),rm=weights.reduce((n,w)=>n+w[1],0);
 const matchedActions=q.match!=="none"&&p.acting?snapshot.identity.actions.map((action,index)=>{
   const lf=lm>0?ready(share(pairs.reduce((s,[a],i)=>s+weights[i][0]*actionP(a,index),0)/lm)):absent;
   const rf=rm>0?ready(share(pairs.reduce((s,[,b],i)=>s+weights[i][1]*actionP(b,index),0)/rm)):absent;
   return {action,leftFrequency:lf,rightFrequency:rf,delta:lf.state==="ready"&&rf.state==="ready"?ready(rf.value-lf.value):absent};
 }):[];
 guard();
 return bounded(rangeContrastResult.parse({...base(snapshot),proof:proof(snapshot,q,[left,right]),relation:"same-node-descriptive-not-causal",left,right,match:q.match,matchedWeight:q.matchedWeight,
   matchedPairs:pairs.length,unmatchedLeft:ll.length-pairs.length,unmatchedRight:rr.length-pairs.length,matchedLeftJointMass:lm,matchedRightJointMass:rm,matchedActions}));
}
