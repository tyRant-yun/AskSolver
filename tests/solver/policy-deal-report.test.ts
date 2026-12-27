import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
import {basename,join} from "node:path";
import {once} from "node:events";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {startRuntime} from "../../runtime/server.ts";
import {studyNode} from "../../contracts/solver/offline-study.ts";
import {readStudyEvBreakdown} from "../../runtime/engines/study-range-attribution.ts";
import {StudyReader} from "../../runtime/engines/offline-study-reader.ts";
import {covered,emptyDealCache,readPolicyDeal,type Deal} from "../../src/modules/analysis/policy-deal-metrics.ts";
import {OfflineStudies} from "../../runtime/analysis/offline-study.ts";
import type {OfflineTurnRow} from "../../contracts/solver/offline-turn-source.ts";

const cpu = process.env.HYBRID_QA_FIXTURES, turn=process.env.DEAL_REPORT_CPU_TURN;
const host = {python: process.env.HYBRID_QA_PYTHON!, evaluationRoot: process.env.HYBRID_QA_CORE!,
  evaluationProtocol:"fixed-policy-hybrid/1" as const, compact:true as const,policyWindow:true as const};
const gpu = process.env.DEAL_REPORT_GPU;
const readJson=(file:string)=>JSON.parse(readFileSync(file,"utf8"));
const near=(x:number,y:number,tol=1e-10)=>assert.ok(Math.abs(x-y)<tol,`${x} != ${y}`);

// Independent enumeration of both private ranges. Neither node.absoluteReach
// nor the reader's compatible/joint mass enters this probability calculation.
function cardProbability(left:OfflineTurnRow[],right:OfflineTurnRow[],board:string[],card:string) {
  let active=0,legal=0;
  for(const l of left) for(const r of right) {
    const holes=[...l.combo.match(/../g)!,...r.combo.match(/../g)!];
    if(new Set([...board,...holes]).size!==board.length+4)continue;
    const w=l.ownReachWeight*r.ownReachWeight;
    active+=w;
    if(!holes.includes(card))legal+=w;
  }
  return legal/active/(52-board.length-4);
}

for(const [name,source] of [["CPU flop",cpu],["CPU turn",turn],["GPU flop",gpu]] as const){
  test(name+" • cards and action weights before EV, both physical streets, cancellation and reopen",{
    skip:!host.python||!host.evaluationRoot||!source,
  },async t=>{
    const archive=source!.endsWith(".rls")?source!:join(source!,"policy.rls");
    const digest=source!.endsWith(".rls")?basename(source!,".rls"):readJson(join(source!,"policy.json")).manifestSha256 as string;
    let allowed=true;
    const attach=async()=>{
      const studies=new OfflineStudies(()=>allowed); t.after(()=>studies.close());
      const key=await studies.trial({archive,digest,label:name,analysisProfile:"fixed-policy-lazy/1"},{...host,policyHost:host});
      return {studies,key};
    };
    const {studies,key}=await attach();
    const first=await studies.view(key,"0.0",1);
    assert.ok(first.study.reports);
    const capability=await studies.reportCapabilities(digest);
    assert.equal(capability.chance,true);
    assert.deepEqual(first.study.reportCapabilities,capability);
    await assert.rejects(studies.report(key,"","chance",null,null),{code:"INVALID_PATH"});
    await assert.rejects(studies.report(key,"0.0","chance",0,null),{code:"INVALID_PATH"});
    const cancelled=AbortSignal.abort();
    await assert.rejects(studies.report(key,"0.0","chance",null,null,cancelled),{name:"AbortError"});
    for(let path="0.0";;){
      const parent=await studies.view(key,path,0);
      const right=await studies.view(key,path,1);
      const report=await studies.report(key,path,"chance",null,null);
      assert("cards" in report);
      assert.equal(report.cards.length,52-parent.publicBoard.length);
      assert.equal(new Set(report.cards.map(c=>c.card)).size,report.cards.length);
      let total=0;
      for(const row of report.cards){
        const p=cardProbability(parent.rows,right.rows,parent.publicBoard,row.card);
        near(row.probability!,p);
        total+=row.probability!;
        assert.deepEqual(row.ev,[null,null]);
        assert.deepEqual(row.eq,[null,null]);
        if(p>0&&row.actions.length)near(row.frequencies!.reduce((a,b)=>a+b,0),1);
      }
      near(total,1);
      const selected=report.cards.find(c=>c.card==="2c"&&(c.probability??0)>0)??report.cards.find(c=>(c.probability??0)>0)!;
      const childPath=path+"."+parent.menu.find(m=>m.card===selected.card)!.index;
      const child=await studies.view(key,childPath,0,null,new AbortController().signal);
      assert.deepEqual(child.study.path,[...parent.study.path,selected.card]);
      assert.deepEqual(child.study.actions,selected.actions);
      assert("evaluation" in child.study && child.study.evaluation?.method==="fixed-subtree-native/1");
      assert.equal(child.study.evaluation.route,"local");
      assert.ok(child.study.evBb.every(Number.isFinite));
      const weights=child.rows.filter(r=>r.compatibleMass>0);
      if(child.actor===0)selected.frequencies!.forEach((freq,k)=>{
        near(freq,weights.reduce((sum,r)=>sum+r.allocation![k]*r.conditionalProbability!,0),1e-8);
      });
      assert.equal((await studies.policyEvaluation(digest,"status")).status,"idle");
      if(parent.publicBoard.length===4)break;
      path=childPath+".0.0";
    }
    allowed=false;
    await assert.rejects(studies.reportCapabilities(digest),{code:"INFORMATION_RESTRICTED"});
    await assert.rejects(studies.report(key,"0.0","chance",null,null),{code:"INFORMATION_RESTRICTED"});
    allowed=true;
    await studies.close();
    const reopened=await attach();
    const repeated=await reopened.studies.report(reopened.key,"0.0","chance",null,null);
    assert("cards" in repeated);
    assert.deepEqual(repeated.cards.map(card=>card.card),first.menu.map(item=>item.card));
  });
}

const manyTurn=process.env.DEAL_REPORT_MANY_TURN;
test("the authenticated 58,395-node direct turn must pass the complete product attribution path",{
  skip:!host.python||!host.evaluationRoot||!manyTurn,
},async t=>{
  const studies=new OfflineStudies(()=>true); t.after(()=>studies.close());
  const digest=readJson(join(manyTurn!,"policy.json")).manifestSha256 as string;
  const key=await studies.trial({archive:join(manyTurn!,"policy.rls"),digest,label:"many",
    analysisProfile:"fixed-policy-lazy/1"},{...host,policyHost:host});
  const breakdown=await studies.report(key,"","ev-breakdown",0,null);
  const range=await studies.report(key,"","range-contributions",0,null);
  assert("rows" in breakdown&&"parts" in range);
  assert.equal(breakdown.rows.length,2);
  assert(Math.abs(range.totalEv-breakdown.nodeEv)<.001);
  for(const row of breakdown.rows)assert(Math.abs(row.totalEv-row.contributions.reduce((a,b)=>a+b,0))<.001);
});

for(const [name,source] of [["trained CPU",cpu],["direct CPU turn",turn],["frozen GPU",gpu]] as const){
  test(name+" • hand and range outcomes, weighted EV, turn/river actor and reopen",{
    skip:!host.python||!host.evaluationRoot||!source,
  },async t=>{
    const archive=source!.endsWith(".rls")?source!:join(source!,"policy.rls");
    const digest=source!.endsWith(".rls")?basename(source!,".rls"):readJson(join(source!,"policy.json")).manifestSha256 as string;
    let allowed=true;
    const attach=async()=>{
      const studies=new OfflineStudies(()=>allowed); t.after(()=>studies.close());
      const key=await studies.trial({archive,digest,label:name,analysisProfile:"fixed-policy-lazy/1"},{...host,policyHost:host});
      return {studies,key};
    };
    const {studies,key}=await attach();
    assert.equal((await studies.reportCapabilities(digest)).evBreakdown,true);
    assert.equal((await studies.reportCapabilities(digest)).contributions,true);
    const paths:string[]=[];
    let path="";
    for(const n of [0,1]){
      if(!n&&source===turn){paths.push(path);continue;}
      const parent=path?path+".0.0":"0.0";
      const menu=await studies.view(key,parent,0);
      const deal=menu.menu.find(m=>m.card&&(m.frequency??0)>0)!;
      path=parent+"."+deal.index;
      paths.push(path);
    }
    const result=[];
    for(const root of paths) for(const seat of [0,1] as const){
      const pos=seat?(root?root+".0":"0"):root;
      await assert.rejects(studies.report(key,pos,"ev-breakdown",1-seat as 0|1,null),{code:"INVALID_PATH"});
      await assert.rejects(studies.report(key,pos,"ev-breakdown",seat,null,AbortSignal.abort()),{name:"AbortError"});
      const [ev,range]=await Promise.all([
        studies.report(key,pos,"ev-breakdown",seat,null),
        studies.report(key,pos,"range-contributions",seat,null),
      ]);
      assert("rows" in ev&&"parts" in range);
      near(ev.rows.reduce((s,r)=>s+r.reach,0),1,1e-7);
      near(ev.rows.reduce((s,r)=>s+r.totalEv*r.reach,0),range.nodeEv,1e-5);
      near(range.totalEv,range.nodeEv,1e-5);
      const values=await studies.view(key,pos,seat,null,new AbortController().signal);
      near(values.study.evBb[seat]!,range.nodeEv,1e-5);
      if(!source!.endsWith(".rls")){
        const reference=await readStudyEvBreakdown(host,{
          archive:join(source!,"full.rls"),label:"Independent Full",
          manifestSha256:readJson(join(source!,"full.json")).manifestSha256,
        },values.study.path,seat);
        assert("rows" in reference.result);
        const previous=reference.result.rows.filter(r=>r.coverage==="available");
        assert.equal(previous.length,ev.rows.length);
        for(const row of ev.rows){
          const wanted=previous.find(r=>r.combo===row.combo);
          assert(wanted?.coverage==="available");
          near(row.reach,wanted.reach,1e-7);
          row.probabilities.forEach((p,i)=>near(p,wanted.probabilities[i],1e-7));
          row.contributions.forEach((v,i)=>near(v,wanted.contributions[i],1e-5));
        }
      }
      const pick=ev.rows[0];
      const one=await studies.report(key,pos,"contributions",seat,pick.combo);
      assert("parts" in one);
      near(one.parts.reduce((s,p)=>s+p.probability,0),1,1e-7);
      near(one.parts.reduce((s,p)=>s+p.ev,0),one.nodeEv,1e-5);
      near(pick.totalEv,one.totalEv);
      near(pick.probabilities.reduce((s,p)=>s+p,0),1,1e-7);
      assert.equal(pick.probabilities.length,6);
      await assert.rejects(studies.report(key,pos,"contributions",seat,"bad"),{code:"INVALID_PATH"});
      result.push(ev);
    }
    assert.equal((await studies.policyEvaluation(digest,"status")).status,"idle");
    allowed=false;
    await assert.rejects(studies.report(key,paths[0],"ev-breakdown",0,null),{code:"INFORMATION_RESTRICTED"});
    allowed=true;
    await studies.close();
    const second=await attach();
    assert.deepEqual(await second.studies.report(second.key,paths[0],"ev-breakdown",0,null),result[0]);
  });
}

const originalReader=process.env.DEAL_REPORT_ORIGINAL_READER;
test("reader without attribution protocol keeps its chance-only capabilities",{
  skip:!cpu||!originalReader||!host.python,
},async t=>{
  const digest=readJson(join(cpu!,"policy.json")).manifestSha256;
  const original={...host,evaluationRoot:originalReader!};
  const studies=new OfflineStudies(()=>true);t.after(()=>studies.close());
  const key=await studies.trial({archive:join(cpu!,"policy.rls"),digest,label:"Original",analysisProfile:"fixed-policy-lazy/1"},{...original,policyHost:original});
  assert.deepEqual(await studies.reportCapabilities(digest),{chance:true,evBreakdown:false,contributions:false});
  assert("cards" in await studies.report(key,"0.0","chance",null,null));
  await assert.rejects(studies.report(key,"0.0.0","ev-breakdown",0,null),{code:"INVALID_PATH"});
});

test("real HTTP • ordered child summaries agree with all stored values, cancel preserves EQ",{
  skip:!cpu||!host.python||!host.evaluationRoot,
},async t=>{
  const folder=mkdtempSync(join(tmpdir(),"asksolver-public-deals-"));
  const rt=startRuntime({directory:folder,workspaceId:"deal-subtrees",port:0});
  t.after(async()=>{await rt.close();rmSync(folder,{force:true,recursive:true});});
  await once(rt.server,"listening");
  const address=rt.server.address();
  assert.ok(address&&typeof address==="object");
  const base="http://127.0.0.1:"+address.port;
  const handle=fetch;
  const studies=rt.service.real.offlineStudies;
  const digest=readJson(join(cpu!,"policy.json")).manifestSha256;
  const key=await studies.trial({archive:join(cpu!,"policy.rls"),digest,label:"CPU",analysisProfile:"fixed-policy-lazy/1"},{...host,policyHost:host});
  const oracle=new StudyReader(host,{archive:join(cpu!,"full.rls"),label:"Full",
    manifestSha256:readJson(join(cpu!,"full.json")).manifestSha256});
  await oracle.start();t.after(()=>oracle.close());
  let requests=0,worst=0;
  const start=performance.now();
  t.mock.method(globalThis,"fetch",async(url:string,opts:RequestInit)=>{
    const q=new URL(url,base);
    assert.equal(q.origin,base);
    assert.equal(q.searchParams.get("board"),key);
    assert.ok(q.searchParams.get("path")!.split(".").length>=3);
    const time=performance.now();
    const response=await handle(q,opts);
    worst=Math.max(worst,performance.now()-time);
    requests++;
    return response;
  });
  for (const path of ["0.0","0.0.0.0.0"]) {
    const parent=await studies.view(key,path,1);
    const q=new URLSearchParams({board:key,path,profile:"solutions",report:"chance"});
    const r=await handle(base+"/api/analysis/offline-turn?"+q);
    assert.equal(r.status,200);
    const cards=(await r.json() as {cards:Deal[]}).cards;
    const cache=emptyDealCache();
    const first=cards.find(c=>c.probability!>0)!;
    const signal=new AbortController().signal;
    const equity=await readPolicyDeal(parent,first,"equity",cache,signal);
    assert(covered(equity,"equity")&&!covered(equity,"values"));
    const abort=new AbortController();
    const cancelled=readPolicyDeal(parent,first,"values",cache,abort.signal);
    abort.abort();
    await assert.rejects(cancelled,{name:"AbortError"});
    assert.deepEqual(cache.summaries.get(first.card),equity);
    const sums=[0,0,0,0];
    for(const card of cards.reverse()){
      if(!card.probability)continue;
      const data=await readPolicyDeal(parent,card,"values",cache,signal);
      assert(covered(data,"values")&&covered(data,"equity"));
      const want=await oracle.request(studyNode,{op:"node",path:[...parent.study.path,card.card]});
      [...data.ev,...data.eq].forEach((value,i)=>{
        near(value!,[...want.ev,...want.eq][i]!,1e-6);
        sums[i]+=value!*card.probability!;
      });
    }
    const original=await oracle.request(studyNode,{op:"node",path:parent.study.path});
    sums.forEach((v,i)=>near(v,[...original.ev,...original.eq][i]!,1e-6));
    const calls=requests;
    await assert.rejects(readPolicyDeal(parent,{...first,probability:1},"values",cache,signal));
    assert.equal(requests,calls);
    assert.equal((await studies.policyEvaluation(digest,"status")).status,"idle");
  }
  console.log(JSON.stringify({requests,elapsedMs:Math.round(performance.now()-start),worstMs:Math.round(worst)}));
});
