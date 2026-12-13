
import {test} from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import type {OfflineShowdownEquity, OfflineTurnRow, OfflineTurnView} from "../../contracts/solver/offline-turn-source";
import {buildOfflineRangeDetails,offlineDetailsPositionKey} from "../../src/modules/analysis/offline-range-details";

const board=["8h","7d","2c"];
const row=(combo:string,ownReachWeight:number,compatibleMass:number,z=.6):OfflineTurnRow=>({
 combo,ownReachWeight,compatibleMass,conditionalProbability:z?compatibleMass/z:null,hand:"",
 allocation:null,equity:null,evBb:null,actionEvBb:null,availability:"available",
});
const view=(player:0|1,rows:OfflineTurnRow[]):OfflineTurnView=>({
 sourceKind:"offline-turn-policy/1",identity:"archive",key:"fixture",kind:"decision",publicBoard:board,
 player,actor:0,path:[],rows,nonterminalEv:"NOT_MATERIALIZED",usedNoSolver:true,
 fixedOopFirstCheck:false,potBb:20,stacksBb:[90,90],steps:[],actionHistory:{actionProduct:1,fullProduct:1},
 defaultPath:[],turnPath:null,readStats:{policyBlockSize:1,verifiedPolicyBlocks:1,totalBlocks:1},
});
const l=view(0,[row("AsAd",.5,.3),row("KsQd",.25,.3),row("9c9d",0,0)]);
const r=view(1,[row("AsKh",.8,.2),row("JhTd",.4,.3),row("Ks2s",.2,.1)]);
const eq=(v:OfflineTurnView,results:OfflineShowdownEquity["results"]):OfflineShowdownEquity=>({
 method:"exact-showdown-reached-range/1",identity:v.identity,key:v.key,path:v.path,board:v.publicBoard,
 player:v.player!,results,runouts:1176,elapsedMs:1,cacheHit:false,
});
const le=eq(l,[{combo:"AdAs",equity:.75},{combo:"QdKs",equity:.25}]);
const re=eq(r,[{combo:"AsKh",equity:.75},{combo:"JhTd",equity:.5},{combo:"Ks2s",equity:0}]);
const near=(actual:number,expected:number)=>assert.ok(Math.abs(actual-expected)<1e-8,actual+" != "+expected);
test("compatibility mass, own count and weighted range share are different and board complete",()=>{
 const d=buildOfflineRangeDetails([l,r],[le,re]);
 near(d.jointMass,.6);
 assert.equal(d.seats[0].positiveReachCombos,2);
 near(d.seats[0].weightedReachCombos,.75);
 near(d.seats[1].weightedReachCombos,1.4);
 near(d.seats[0].strength.find(g=>g.label==="一对")!.rangeShare!,.5);
 const aa=d.seats[0].cells.find(x=>x.hand==="AA")!;
 assert.equal(aa.legalCombos,6);
 near(aa.reachDensity!,1/12);
 near(aa.rangeShare!,.5);
 assert.equal(d.seats[0].cells.find(x=>x.hand==="88")!.legalCombos,3);
 near(d.seats[0].cells.reduce((s,x)=>s+x.legalCombos,0),1176);
 near(d.seats[0].cells.reduce((s,x)=>s+x.rangeShare!,0),1);
 near(d.seats[0].meanEquity!, .5);near(d.seats[1].meanEquity!, .5);
 assert.equal(d.seats[1].rows.find(x=>x.combo==="Ks2s")!.equity,0);
 assert.equal(d.evAvailable,false);assert.equal(d.eqrAvailable,false);
 assert.equal(d.series[0].rows[0].evBb,null);
 const curve=d.seats[0].equitySegments!;
 near(curve.reduce((sum,x)=>sum+(x.x1-x.x0)*x.value,0),d.seats[0].meanEquity!);
 assert.equal(curve[curve.length-1].x1,1);
});
test("missing or stale EQ never becomes zero or creates a partial normalized chart",()=>{
 const p=buildOfflineRangeDetails([l,r],[{...le,results:le.results.slice(0,1)},{...re,path:[1]}]);
 assert.equal(p.seats[0].equityStatus,"partial");
 near(p.seats[0].equityCoverage!, .5);
 assert.equal(p.seats[0].meanEquity,null);assert.equal(p.seats[0].equitySegments,null);
 assert.equal(p.seats[1].equityStatus,"stale");
 assert.ok(p.seats[1].rows.every(x=>x.equity===null));
 assert.notEqual(offlineDetailsPositionKey(l),offlineDetailsPositionKey({...l,key:"other"}));
 assert.notEqual(offlineDetailsPositionKey(l),offlineDetailsPositionKey({...l,publicBoard:[...l.publicBoard,"Qs"]}));
 assert.throws(()=>buildOfflineRangeDetails([l,{...r,identity:"other"}]),/mixed archive positions/);
});
test("rejects mismatched normalized weights, duplicate or dead rows and noncomplementary fully known equity",()=>{
 assert.throws(()=>buildOfflineRangeDetails([{...l,rows:[...l.rows!,row("AdAs",0,0)]},r]),/collision or duplicate/);
 assert.throws(()=>buildOfflineRangeDetails([{...l,rows:[...l.rows!,row("8hAs",0,0)]},r]),/collision or duplicate/);
 assert.throws(()=>buildOfflineRangeDetails([{...l,rows:[{...l.rows![0],conditionalProbability:.25},...l.rows!.slice(1)]},r]),/conditional denominator/);
 assert.throws(()=>buildOfflineRangeDetails([l,r],[le,{...re,results:re.results.map(q=>({...q,equity:1}))}]),/add to one/);
 const zero=buildOfflineRangeDetails([view(0,[row("AsAd",.5,0,0)]),view(1,[row("AsKh",.8,0,0)])]);
 assert.equal(zero.jointMass,0);assert.equal(zero.seats[0].weightedReachCombos,.5);
 assert.equal(zero.seats[0].rows[0].conditionalProbability,null);
 assert.equal(zero.seats[0].meanEquity,null);
});
const conditional = {rounds: 448, halfNashConvCbb: 6.9, rootPotBb: 20} as const;
const atConditionalDecision = (cards: string[]): [OfflineTurnView, OfflineTurnView] => [
  {...l, publicBoard: cards, path: [1, 2, 2, 1], conditionalStudy: conditional},
  {...r, publicBoard: cards, path: [1, 2, 2, 1], conditionalStudy: conditional},
];

test("saved conditional decisions show turn and river ranges even without stored EV or equity", () => {
  for (const [extra, legalCombos] of [[["Qh"], 1128], [["Qh", "3c"], 1081]] as const) {
    const details = buildOfflineRangeDetails(atConditionalDecision([...board, ...extra]));
    near(details.jointMass, .6);
    assert.equal(details.evAvailable, false);
    assert.equal(details.eqrAvailable, false);
    for (const seat of details.seats) {
      assert.equal(seat.cells.reduce((sum, cell) => sum + cell.legalCombos, 0), legalCombos);
      near(seat.cells.reduce((sum, cell) => sum + (cell.rangeShare ?? 0), 0), 1);
      assert.equal(seat.equityStatus, "unknown");
      assert.equal(seat.meanEquity, null);
      assert.equal(seat.equitySegments, null);
    }
  }
});

test("conditional river details reject mixed sources, mismatched boards, and blocked private cards", () => {
  const [left, right] = atConditionalDecision([...board, "Qh", "3c"]);
  const legacy = ({conditionalStudy, ...archive}: OfflineTurnView) => archive;
  assert.throws(() => buildOfflineRangeDetails([left, legacy(right)]), /mixed archive scope/);
  assert.throws(() => buildOfflineRangeDetails([legacy(left), legacy(right)]), /bad archive public board/);
  assert.throws(() => buildOfflineRangeDetails([left, {...right, publicBoard: [...board, "Qh", "3d"]}]), /mixed archive positions/);
  assert.throws(
    () => buildOfflineRangeDetails([{...left, rows: [...left.rows!, row("3cAs", 0, 0)]}, right]),
    /board collision/,
  );
});

test("real archive 224 root and Qs coverage, optional local fixture",
 {skip:!process.env.RIVERLINE_TEST_224_SOLUTIONS}, async()=>{
  const require=createRequire(import.meta.url);
  const {createDroppedOfflineTurnApi}=require("../../runtime/analysis/offline-turn-source.cjs");
  const api=createDroppedOfflineTurnApi(process.env.RIVERLINE_TEST_224_SOLUTIONS);
  const entry=api.catalog().entries.find((x:{label:string})=>x.label==="GPU 224 rounds");
  assert.ok(entry,"224-round drop fixture unavailable");
  for(const [path,weighted,e,counts] of [
    ["",[275.5799,370.4689],[.558196989271225,.44180301072877587],[671,451]],
    ["0.1.2.1.40",[4.135275465097105,27.050425005920143],[.47766726102812807,.5223327389718709],[636,386]],
  ] as const){
    const views=[api.view(entry.key,path,0),api.view(entry.key,path,1)] as [OfflineTurnView,OfflineTurnView];
    const equities:[OfflineShowdownEquity,OfflineShowdownEquity]=[
      await api.equity(entry.key,path,0,new AbortController().signal),
      await api.equity(entry.key,path,1,new AbortController().signal),
    ];
    const d=buildOfflineRangeDetails(views,equities);
    for(const i of [0,1] as const){
      const s=d.seats[i];
      assert.equal(s.positiveReachCombos,counts[i]);near(s.weightedReachCombos,weighted[i]);
      near(s.meanEquity!,e[i]);near(s.equityCoverage!,1);
      assert.ok(s.equitySegments?.length);
    }
  }
});
