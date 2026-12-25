import assert from "node:assert/strict";
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {once} from "node:events";
import {startRuntime} from "../../runtime/server.ts";
const base=process.env.HYBRID_BENCH_BASE!,core=process.env.HYBRID_QA_CORE!,old=process.env.HYBRID_BENCH_OLD!,python=process.env.HYBRID_QA_PYTHON!;
assert(base&&core&&old&&python,"required public-only acceptance paths");
type Data=any;
const measurements:Data[]=[];
const span=async<T,>(name:string,fn:()=>Promise<T>)=>{
 const t=performance.now();try{const v=await fn();measurements.push({name,ms:performance.now()-t});return v;}catch(e){measurements.push({name,ms:performance.now()-t,error:e instanceof Error?e.message:String(e)});throw e;}
};
const paths=[["narrow",process.env.HYBRID_QA_FIXTURES!],["wide",join(base,"wide-public")]];
const output:Data={samples:[],measurements};
for(const [name,folder] of paths){
 const receipt=JSON.parse(readFileSync(join(folder,"policy.json"),"utf8"));
 const byMode:Data={};
 for(const mode of ["baseline","hybrid"]){
  const namespace=name+"/"+mode+"/";
  const directory=mkdtempSync(join(tmpdir(),"public-fixed-policy-bench-"));
  const rt=startRuntime({directory,workspaceId:"public-fixed-policy-bench",port:0});
  try{
   await once(rt.server,"listening");const address=rt.server.address();assert.ok(address&&typeof address==="object");
   const origin="http://127.0.0.1:"+address.port;
   const token=(await(await fetch(origin+"/api/analysis/session")).json()).token;
   const host={python,evaluationRoot:mode==="hybrid"?core:old,compact:true as const,metricDeadlineMs:30_000,
     ...(mode==="hybrid"?{evaluationProtocol:"fixed-policy-hybrid/1" as const}:{})};
   const studies=rt.service.real.offlineStudies;
   const key=await span(namespace+"mount",()=>studies.trial({archive:join(folder,"policy.rls"),digest:receipt.manifestSha256,label:name,analysisProfile:"fixed-policy-lazy/1"},{...host,policyHost:host}));
   const get=async(path:string,metric?:"equity"|"values",seat=0,signal?:AbortSignal)=>{
    const r=await fetch(origin+"/api/analysis/offline-turn?"+new URLSearchParams({profile:"solutions",board:key,path,player:String(seat),...(metric?{[metric]:"1"}:{})}),{signal});
    const v=await r.json();if(r.status!==200)throw Error(v.code??String(r.status));return v;
   };
   const rootCmd=async(action:string)=>{const r=await fetch(origin+"/api/analysis/policy-evaluation",{method:"POST",headers:{"Content-Type":"application/json","x-riverline-session":token},body:JSON.stringify({action,studyId:receipt.manifestSha256})});const v=await r.json();if(r.status!==200)throw Error(v.code??String(r.status));return v;};
   const root=await span(namespace+"root-strategy-cold",()=>get(""));
   assert.equal(root.study.valueStatus,"deferred");assert.deepEqual(root.study.evBb,[null,null]);
   let rootStart:Data;
   // Start both variants' same root theoretical value work before subsequent navigation.
   let baselineRoot:Promise<Data>|undefined;
   if(mode==="hybrid")rootStart=await span(namespace+"root-background-admit",()=>rootCmd("start-root"));
   else baselineRoot=span(namespace+"root-values-cold",()=>get("","values")).catch(e=>({error:e.message}));
   const delay=(ms:number)=>new Promise(r=>setTimeout(r,ms));
   await delay(75);
   const turnMenu=await span(namespace+"turn-menu",()=>get("0.0"));
   const i=turnMenu.menu.findIndex((c:{card:string})=>c.card==="2c");assert.ok(i>=0);
   const turnPath="0.0."+i;
   const turn=await span(namespace+"turn-strategy",()=>get(turnPath));assert.equal(turn.study.valueStatus,"deferred");
   const riverParent=turnPath+".0.0";
   const riverMenu=await span(namespace+"river-menu",()=>get(riverParent));
   const j=riverMenu.menu.findIndex((c:{card:string})=>c.card==="2h");assert.ok(j>=0);
   const riverPath=riverParent+"."+j;
   const river=await span(namespace+"river-strategy",()=>get(riverPath));assert.equal(river.study.valueStatus,"deferred");
   let turnEq:Data,riverEq:Data,riverValues:Data,rootValues:Data,rootExit:Data;
   if(mode==="hybrid"){
     turnEq=await span(namespace+"turn-first-equity",()=>get(turnPath,"equity"));
     riverEq=await span(namespace+"river-first-equity",()=>get(riverPath,"equity"));
     const ai=studies.researchEquity(receipt.manifestSha256,river.study.path,1);
     riverValues=await span(namespace+"river-first-values",()=>get(riverPath,"values"));
     const aiResult=await ai;assert.deepEqual(aiResult.node.path,river.study.path);
     assert.deepEqual(riverEq.study.evBb,[null,null]);assert.equal(riverEq.study.valueStatus,"equity-ready");
     let s=await rootCmd("status");const t=performance.now();
     while(["queued","running","paused"].includes(s.status)&&performance.now()-t<30000){await delay(50);s=await rootCmd("status");}
     rootExit=s;
     if(s.status==="complete")rootValues=await span(namespace+"root-values-readback",()=>get("","values"));
     else if(["queued","running","paused"].includes(s.status))await rootCmd("cancel");
   }else{
     riverValues=await span(namespace+"river-first-values",()=>get(riverPath,"values")).catch(e=>({error:e.message}));
     rootValues=await baselineRoot;
   }
   for(let k=0;k<10;k++){
     const a=await span(namespace+"river-strategy-warm",()=>get(riverPath));assert.deepEqual(a.study.path,river.study.path);
     if(riverValues?.study){const v=await span(namespace+"river-values-warm",()=>get(riverPath,"values"));assert.deepEqual(v.study.evBb,riverValues.study.evBb);}
     if(mode==="hybrid"){const v=await span(namespace+"river-equity-warm",()=>get(riverPath,"equity"));assert.deepEqual(v.study.equity,riverEq.study.equity);}
   }
   if(mode==="hybrid"&&name==="narrow"&&process.env.HYBRID_QA_OUTPUT){
     const childStrategy=await get("0"),childEquity=await get("0","equity"),childValues=await get("0","values");
     writeFileSync(process.env.HYBRID_QA_OUTPUT,JSON.stringify({childStrategy,childEquity,childValues},null,2));
   }
   byMode[mode]={root,river,riverValues,rootValues,turnEq,riverEq,rootStart,rootExit};
  }finally{await rt.close();rmSync(directory,{recursive:true,force:true});}
 }
 const b=byMode.baseline,h=byMode.hybrid;
 assert.deepEqual(b.root.rows,h.root.rows);assert.deepEqual(b.river.rows,h.river.rows);
 const maxDiff=(a:Data,b:Data)=>Math.max(...a.map((x:Data,i:number)=>x===null&&b[i]===null?0:Math.abs(x-b[i])));
 const riverEvDiff=b.riverValues?.study&&h.riverValues?.study?maxDiff(b.riverValues.study.evBb,h.riverValues.study.evBb):null;
 const rootEvDiff=b.rootValues?.study&&h.rootValues?.study?maxDiff(b.rootValues.study.evBb,h.rootValues.study.evBb):null;
 if(riverEvDiff!==null)assert.ok(riverEvDiff<1e-6);
 if(rootEvDiff!==null)assert.ok(rootEvDiff<1e-6);
 output.samples.push({name,manifestSha256:receipt.manifestSha256,riverEvDiff,rootEvDiff,rootStart:h.rootStart,rootExit:h.rootExit,
   baselineRootError:b.rootValues?.error??null,baselineRiverError:b.riverValues?.error??null,hybridRootReady:!!h.rootValues});
}
const p=(a:number[],q:number)=>a.sort((a,b)=>a-b)[Math.ceil(q*a.length)-1];
output.aggregates=Object.fromEntries([...new Set(measurements.map(m=>m.name))].map(name=>{const values=measurements.filter(m=>m.name===name&&!m.error).map(m=>m.ms);return[name,{n:values.length,p50:values.length?p([...values],.5):null,p95:values.length?p([...values],.95):null}]}));
writeFileSync(join(base,"public-policy-bench.json"),JSON.stringify(output,null,2));
console.log(JSON.stringify({samples:output.samples,aggregates:output.aggregates},null,2));
