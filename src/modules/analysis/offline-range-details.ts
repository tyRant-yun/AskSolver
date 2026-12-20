
import type {OfflineShowdownEquity,OfflineTurnRow,OfflineTurnView} from "../../../contracts/solver/offline-turn-source";
import {classifyCombo,madeLabels} from "./hand-classification";
import type {ResultRow} from "./ResultViews";
import {distributionSegments,type RangeDistributionSeries} from "./range-distribution";
import {comboHand,comboKey} from "./workbench-data";

type Seat=0|1;
type SideView=OfflineTurnView & {rows:OfflineTurnRow[]};
type Parsed=OfflineTurnRow & {key:string;lo:number;hi:number};
const slots=[0,1] as const;
const ranks="23456789TJQKA",suits="cdhs";
const deck=[...ranks].flatMap(rank=>[...suits].map(suit=>rank+suit));
const same=<T>(a:readonly T[],b:readonly T[])=>a.length===b.length&&a.every((x,i)=>x===b[i]);
const sane=(x:number)=>Number.isFinite(x)&&x>=0;
const approx=(a:number,b:number)=>Math.abs(a-b)<=1e-12+2e-8*Math.max(a,b);
const invalid=(why:string):never=>{throw Error("OFFLINE_DETAILS_INVALID: "+why);};

export function offlineDetailsPositionKey(view:OfflineTurnView) {
  return JSON.stringify([view.identity,view.key,view.path,view.publicBoard]);
}

function boardCards(board:string[], conditional=false) {
  if(!(conditional?[3,4,5]:[3,4]).includes(board.length)||new Set(board).size!==board.length||
     board.some(card=>!deck.includes(card)))return invalid("bad archive public board");
  return new Set(board);
}
function parseRows(view:SideView,dead:Set<string>):Parsed[]{
  const seen=new Set<string>();
  if(view.rows.length>1326)return invalid("too many archive rows");
  return view.rows.map(row=>{
    if(!/^(?:[2-9TJQKA][cdhs]){2}$/.test(row.combo))return invalid("bad combo");
    const a=row.combo.slice(0,2),b=row.combo.slice(2),key=comboKey(row.combo);
    const first=deck.indexOf(a),second=deck.indexOf(b);
    if(a===b||dead.has(a)||dead.has(b)||seen.has(key))return invalid("board collision or duplicate private cards");
    if(!sane(row.ownReachWeight)||row.ownReachWeight>1+2e-8||!sane(row.compatibleMass))
      return invalid("bad archived reach");
    seen.add(key);
    const both=[first,second];
    return {...row,key,lo:both.reduce((v,i)=>i<32?v|(1<<i):v,0),
      hi:both.reduce((v,i)=>i>=32?v|(1<<(i-32)):v,0)};
  });
}

function verifiedEquity(view:SideView,response:OfflineShowdownEquity|undefined,known:Set<string>) {
  const values=new Map<string,number|null>();
  if(!response)return {values,status:"unknown" as const};
  if(response.method!=="exact-showdown-reached-range/1"||response.identity!==view.identity||
     response.key!==view.key||response.player!==view.player||!same(response.path,view.path)||
     !same(response.board,view.publicBoard))return {values,status:"stale" as const};
  for(const row of response.results){
    if(!/^(?:[2-9TJQKA][cdhs]){2}$/.test(row.combo))return {values:new Map(),status:"invalid" as const};
    const key=comboKey(row.combo);
    if(!known.has(key)||values.has(key)||(row.equity!==null&&(!sane(row.equity)||row.equity>1)))
      return {values:new Map(),status:"invalid" as const};
    values.set(key,row.equity);
  }
  return {values,status:"valid" as const};
}

function classLegality(dead:Set<string>){
  const sizes=new Map<string,number>();
  for(let a=0;a<52;a++)for(let b=a+1;b<52;b++){
    if(dead.has(deck[a])||dead.has(deck[b]))continue;
    const hand=comboHand(deck[a]+deck[b]);
    sizes.set(hand,(sizes.get(hand)??0)+1);
  }
  return sizes;
}

export function buildOfflineRangeDetails(
  views:readonly [OfflineTurnView,OfflineTurnView],
  equities:readonly [OfflineShowdownEquity|undefined,OfflineShowdownEquity|undefined]=[undefined,undefined],
) {
  for(const seat of slots){
    const v=views[seat];
    if(v.sourceKind!=="offline-turn-policy/1"||v.kind!=="decision"||v.player!==seat||!Array.isArray(v.rows))
      return invalid("need both seats at a decision");
  }
  const siteKey=offlineDetailsPositionKey(views[0]);
  if(siteKey!==offlineDetailsPositionKey(views[1]))return invalid("mixed archive positions");
  const board=views[0].publicBoard;
  const conditional=views[0].conditionalStudy!==undefined;
  if(conditional!==(views[1].conditionalStudy!==undefined))return invalid("mixed archive scope");
  const archived=views[0].nonterminalEv==="ARCHIVED";
  if(archived!==(views[1].nonterminalEv==="ARCHIVED"))return invalid("mixed archive scope");
  const dead=boardCards(board,conditional||archived);
  const legal=classLegality(dead);
  const parsed=slots.map(seat=>parseRows(views[seat] as SideView,dead));
  const compatible=parsed.map(side=>new Float64Array(side.length));
  // Audit both marginal weights from one shared list of disjoint private pairs.
  // Direct accumulation avoids subtraction cancellation when only tiny reached mass remains.
  for(let i=0;i<parsed[0].length;i++){
    const left=parsed[0][i];if(left.ownReachWeight===0)continue;
    for(let j=0;j<parsed[1].length;j++){
      const right=parsed[1][j];
      if(right.ownReachWeight===0||(left.lo&right.lo)||(left.hi&right.hi))continue;
      compatible[0][i]+=right.ownReachWeight;
      compatible[1][j]+=left.ownReachWeight;
    }
  }
  const weights=parsed.map((side,p)=>side.map((row,i)=>row.ownReachWeight*compatible[p][i]));
  const mass=weights.map(side=>side.reduce((sum,value)=>sum+value,0));
  if(!approx(mass[0],mass[1]))return invalid("joint marginals do not agree");

  function summarize(seat:Seat){
    const side=parsed[seat],z=mass[seat],v=views[seat] as SideView;
    const joined=verifiedEquity(v,equities[seat],new Set(side.filter(r=>r.ownReachWeight>0).map(r=>r.key)));
    const cells=new Map([...legal].map(([hand,legalCombos])=>[hand,{hand,legalCombos,
      positiveReachCombos:0,weightedReachCombos:0,jointSupportCombos:0,jointMass:0,
      reachDensity:null as number|null,rangeShare:null as number|null}]));
    const strength=madeLabels.map(label=>({label,weightedReachCombos:0,jointMass:0,rangeShare:null as number|null}));
    let positiveReachCombos=0,weightedReachCombos=0,jointSupportCombos=0,eqMass=0,eqValue=0;
    const rows:ResultRow[]=side.map((r,i)=>{
      const joint=weights[seat][i],probability=z>0?joint/z:null;
      if(!approx(joint,r.compatibleMass)||(probability===null?r.conditionalProbability!==null:
        (r.conditionalProbability===null||!sane(r.conditionalProbability)||!approx(probability,r.conditionalProbability))))
        return invalid("runtime joint weight or conditional denominator differs");
      const hand=comboHand(r.combo),cell=cells.get(hand);
      const category=classifyCombo(r.combo,board);
      if(!cell||!category)return invalid("unable to classify archive combo");
      const bin=strength.find(b=>b.label===category.made)!;
      bin.weightedReachCombos+=r.ownReachWeight;bin.jointMass+=joint;
      weightedReachCombos+=r.ownReachWeight;cell.weightedReachCombos+=r.ownReachWeight;
      if(r.ownReachWeight>0){positiveReachCombos++;cell.positiveReachCombos++;}
      const equity=joint>0?(archived?r.equity:joined.values.get(r.key)??null):null;
      if(joint>0){
        jointSupportCombos++;cell.jointSupportCombos++;cell.jointMass+=joint;
        if(equity!==null){eqMass+=joint;eqValue+=joint*equity;}
      }
      return {combo:r.combo,hand,ownReachWeight:r.ownReachWeight,compatibleMass:joint,
        conditionalProbability:probability,allocation:r.allocation,equity,
        availability:r.availability,evBb:archived?r.evBb:null,actionEvBb:archived?r.actionEvBb:null};
    });
    for(const cell of cells.values()){
      cell.reachDensity=cell.weightedReachCombos/cell.legalCombos;
      cell.rangeShare=z>0?cell.jointMass/z:null;
    }
    for(const bin of strength)bin.rangeShare=z>0?bin.jointMass/z:null;
    const complete=z>0 && rows.every(r=>!(r.compatibleMass!>0)||r.equity!==null);
    const meanEquity=complete?eqValue/z:null;
    const equitySegments=complete?distributionSegments(rows,"equity"):null;
    if(equitySegments?.length)equitySegments[equitySegments.length-1].x1=1;
    return {rows,cells:[...cells.values()],strength,positiveReachCombos,weightedReachCombos,jointSupportCombos,
      meanEquity,equityCoverage:(archived||joined.status==="valid")&&z>0?eqMass/z:null,
      equityStatus:complete?"ready" as const:archived||joined.status==="valid"?"partial" as const:joined.status,equitySegments};
  }
  const seats=[summarize(0),summarize(1)] as const;
  if(seats[0].meanEquity!==null&&seats[1].meanEquity!==null&&
    Math.abs(seats[0].meanEquity+seats[1].meanEquity-1)>2e-7)
    return invalid("both showdown equity marginals must add to one");
  const series:[RangeDistributionSeries,RangeDistributionSeries]=[
    {label:"OOP",rows:seats[0].rows},{label:"IP",rows:seats[1].rows},
  ];
  const evAvailable=archived&&mass[0]>0&&seats.every(s=>s.rows.every(r=>!r.compatibleMass||r.evBb!==null));
  const eqrAvailable=evAvailable&&views[0].nonterminalEv==="ARCHIVED"&&views[0].study.eqr.every(v=>v!==null);
  return {siteKey,board:[...board],jointMass:mass[0],seats,series,evAvailable,eqrAvailable};
}
