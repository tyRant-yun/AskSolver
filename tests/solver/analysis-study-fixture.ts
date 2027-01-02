import assert from "node:assert/strict";
import type {ResearchFocus} from "../../contracts/research.ts";
import {studyMeta,studyRange,studyNode,type StudyNode} from "../../contracts/solver/offline-study.ts";
import {navigateOfflinePosition} from "../../runtime/analysis/offline-study.ts";

export const studyId="8".repeat(64);
const gameId="9".repeat(64);
const contextId="2".repeat(64);
export const focus:ResearchFocus={studyId,path:[],seat:0,panel:"strategy",combo:"QdJd"};
const board=["Js","8d","4c"];
export function syntheticStudy() {
  const meta=studyMeta.parse({
    gameId,contextId,game:{board,paidBb:[0,0]},scope:"complete-tree",
    analysis:"riverline-policy-evaluation/2",mode:"fixed-policy",currency:"bb",
    units:{amount:"cbb",ev:"display-bb",quality:"centred-bb",frequency:"fraction",equity:"fraction"},
    provenance:{nodes:3},strategyEncoding:"raw-average-fp32",
  });
  const pathNode = (path:StudyNode["path"])=>{
    const facing=path[0]===1;
    assert.ok(path.length===0 || path.length===1 && (facing||path[0]===0));
    return studyNode.parse({gameId,path,actor:path.length?1:0,board,kind:"decision",
      actions:facing?["fold","call","raise-to:1800"]:["check","bet-to:600"],
      absoluteReach:path.length?facing?0.35:0.65:1,potBb:facing?18:12,
      frequencies:facing?[0.55,0.30,0.15]:path.length?[0.45,0.55]:[0.65,0.35],
      ev:[null,null],eq:[null,null],eqr:[null,null],valueStatus:"stored-deferred"});
  };
  const reader={available:()=>true,request:async (_:unknown,q:{path:StudyNode["path"]})=>pathNode(q.path)};
  const book={root:pathNode([]),reader,meta:{...meta,spec:{stack:7200}}} as unknown as Parameters<typeof navigateOfflinePosition>[0];
  const reads:{seat?:number;includeValues:boolean;path:StudyNode["path"]}[]=[];
  const state={changeContextAfter:Infinity,allowValues:false};
  function metrics(handClass:string,combo:string,mix:number[]|null,values:boolean) {
    return {combo,handClass,blocked:false,reach:1,opponentMass:1,jointMass:1,
      ev:values?1.2:null,eq:values?0.48:null,eqr:null,strategy:mix,
      actionEv:values && mix?mix.map(()=>1.2):null,bestEvBb:null,actionLossBb:null,strategyLossBb:null};
  }
  return {reads,state,host:{
    hasArchive:async (key:string)=> key==="study-"+studyId,
    reportCapabilities:async()=>({chance:false,contributions:false,evBreakdown:false}),
    fixedPolicyEquityAvailable:async()=>false,
    researchIndices:async (_:string,path:StudyNode["path"])=>path,
    research:async (id:string,path:StudyNode["path"],seat?:0|1,ledger=false,includeValues=false)=>{
      assert.equal(id,studyId);
      const n=pathNode(path);
      reads.push({seat,path,includeValues});
      if(includeValues&&!state.allowValues)throw Object.assign(Error("Unavailable"),{code:"REPORT_UNAVAILABLE"});
      const node=includeValues ? studyNode.parse({...n,valueStatus:undefined,ev:[1.2,1.2],eq:[0.48,0.52]}) : n;
      const acting=seat===node.actor;
      const selected=acting ? path.length?node.frequencies:[0.3,0.7] : null;
      const other=acting ? path.length?node.frequencies:[1,0] : null;
      const a=metrics("QJs","QdJd",selected,includeValues);
      const b=metrics("76s","7s6s",other,includeValues);
      const classes=Object.fromEntries([a,b].map(s=>[s.handClass,{
        combos:[s.combo],share:0.5,jointMass:1,frequencies:s.strategy,ev:s.ev,eq:s.eq,eqr:s.eqr,
      }]));
      return {node,meta:reads.length>state.changeContextAfter?{...meta,contextId:"4".repeat(64)}:meta,
        rootPotBb:12,report:seat!==undefined?studyRange.parse({node,seat,jointMass:2,rows:[a,b],classes}):undefined,
        ledger:ledger?(await navigateOfflinePosition(book,path,n)).ledger:undefined,
        valueStatus:node.valueStatus};
    },
  }};
}
