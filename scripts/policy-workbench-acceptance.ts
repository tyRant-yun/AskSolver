/** Opt-in real Workbench acceptance; existing pinned CPU package + explicit research Core reader. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve, join } from "node:path";
import { once } from "node:events";
import {execFileSync} from "node:child_process";
import { chromium } from "playwright";
import { startRuntime } from "../runtime/server.ts";
const [stage,core,files,out,python]=process.argv.slice(2).map(x=>resolve(x));
mkdirSync(out,{recursive:true});
const hash=(p:string)=>createHash("sha256").update(readFileSync(p)).digest("hex");
const cfg={root:stage,pin:hash(join(stage,"compact","manifest.json")),adapter:hash(join(stage,"compact-entry.py"))};
const profile=join(out,"profile");
assert(!existsSync(profile),"QA profile must be new");
const productBuild=JSON.parse(readFileSync(resolve("dist/build.json"),"utf8"));
const rev=(cwd:string)=>execFileSync("git",["rev-parse","HEAD"],{cwd,encoding:"utf8"}).trim();
const clean=(cwd:string)=>!execFileSync("git",["status","--porcelain"],{cwd,encoding:"utf8"}).trim();
const coreCommit=rev(core);
assert.equal(productBuild.productCommit,rev(process.cwd()));
assert.equal(productBuild.dirty,false);
assert(clean(core),"Core consumer must be clean");
const lazy=JSON.parse(readFileSync(join(files,"lazy-receipt-v2.json"),"utf8")).manifestSha256;
const full=JSON.parse(readFileSync(join(files,"full-receipt.json"),"utf8")).manifestSha256;
const gpu=JSON.parse(readFileSync(join(files,"gpu-fixture-receipt.json"),"utf8")).manifestSha256;
const records:any[]=[];
const make=async(metricBudgetBytes?:number,enabled=true)=>{
  const runtime=startRuntime({compact:cfg,...(enabled?{policyHost:{python,evaluationRoot:core,compact:true as const,metricBudgetBytes}}:{}),port:0,serve:true,directory:profile,frontendDirectory:resolve("dist")});
  await once(runtime.server,"listening");
  const address=runtime.server.address();assert(address&&typeof address==="object");
  const base="http://127.0.0.1:"+address.port;
  const token=(await (await fetch(base+"/api/analysis/session")).json()).token;
  return {runtime,base,token};
};
let live=await make();
let browser;
const digestUrl=(base:string,id:string,path="")=>base+"/solver/real?offlineProfile=solutions&offlineStudy=study-"+id+(path?"&offlinePath="+path:"");
const api=(base:string,id:string,path:string,seat:number,values=false)=>base+"/api/analysis/offline-turn?"+new URLSearchParams({profile:"solutions",board:"study-"+id,path,player:String(seat),...(values?{values:"1"}:{})});
async function importFull(){
  const response=await fetch(live.base+"/api/compact/import?"+new URLSearchParams({digest:full,name:"Same policy Full"}),{method:"POST",headers:{"x-riverline-session":live.token},body:readFileSync(join(files,"small-full.rls"))});
  assert(response.ok,await response.text());
}
async function research(tool:string,input:unknown){
  return (await fetch(live.base+"/api/research",{method:"POST",headers:{"x-riverline-session":live.token,"Content-Type":"application/json"},body:JSON.stringify({tool,input})})).json();
}
try{
  await importFull();
  browser=await chromium.launch({channel:"chrome",headless:true});
  const context=await browser.newContext({viewport:{width:1366,height:850},locale:"zh-CN"});
  const page=await context.newPage();
  const errors:string[]=[];page.on("pageerror",e=>errors.push(e.message));
  page.setDefaultTimeout(20_000);
  await page.goto(digestUrl(live.base,full));
  await page.locator('[data-matrix-role="strategy"] button').first().waitFor();
  await page.getByRole("button",{name:/打开研究|Open study/i}).click();
  const drawer=page.locator(".study-files");
  await drawer.locator('input[type="file"]').setInputFiles([join(files,"small-policy-v2.rls"),join(files,"lazy-receipt-v2.json")]);
  const row=drawer.locator("article").filter({hasText:"small-policy-v2"});
  await row.waitFor();
  assert.match(await row.innerText(),/策略优先/);
  await drawer.locator('input[type="file"]').setInputFiles([join(files,"gpu-fixture.rls"),join(files,"gpu-fixture-receipt.json")]);
  await drawer.locator("article").filter({hasText:"gpu-fixture"}).waitFor();
  await page.screenshot({path:join(out,"library-zh.png")});
  await row.locator('a[href*="offlineStudy"]').last().click();
  await page.locator('[data-policy-values="deferred"]').waitFor();
  const matrix=page.locator('[data-matrix-role="strategy"] button');
  assert.equal(await matrix.count(),169);
  await page.screenshot({path:join(out,"root-deferred-zh.png")});
  const root=await (await fetch(api(live.base,lazy,"",0))).json();
  assert.equal(root.study.valueStatus,"deferred");
  assert.ok(root.rows.every((r:any)=>r.evBb===null));
  // Start a real value request then immediately use the actual Check arrow.
  // The new IP strategy must open while the prior root evaluator is pending,
  // and a late result must not overwrite that different physical position.
  const failed:string[]=[];
  page.on("requestfailed",r=>{if(r.url().includes("values=1"))failed.push(r.failure()?.errorText??"unknown")});
  const started=page.waitForRequest(r=>r.url().includes("values=1"));
  await page.locator('[data-policy-values="deferred"]').click();
  await started;
  await page.locator(".rl-choice").first().getByRole("button").last().click();
  await page.waitForURL(u=>u.searchParams.get("offlinePath")==="0");
  await page.locator('[data-policy-values="deferred"]').waitFor();
  await page.waitForTimeout(1100);
  assert.equal(await page.locator('[data-policy-values="ready"]').count(),0);
  assert.ok(failed.some(e=>/abort/i.test(e)),JSON.stringify(failed));
  records.push({navigationDuringMetrics:true,failed});
  await page.goto(digestUrl(live.base,lazy));
  await page.locator('[data-policy-values="deferred"]').waitFor();
  // A real request from the value button, not a synthetic metric fixture.
  await page.locator('[data-policy-values="deferred"]').click();
  await page.locator('[data-policy-values="ready"]').waitFor();
  await page.screenshot({path:join(out,"root-ready-zh.png")});
  const r=(await research("node.inspect",{studyId:lazy,path:[]}));assert.equal(r.ok,true,JSON.stringify(r));
  assert.equal(r.data.valueStatus,"deferred");
  const valued=await research("node.inspect",{studyId:lazy,path:[],includeValues:true});
  assert.equal(valued.ok,true,JSON.stringify(valued));assert.equal(valued.data.valueStatus,"ready");
  const nodePaths:any[][]=[[],[0,0,"Ac"],[0,0,"Ac",0,0,"8c"],[0,0,"Ac",1]];
  for(const nodePath of nodePaths){
    const locate=await research("node.locate",{studyId:lazy,path:nodePath});
    assert.equal(locate.ok,true,JSON.stringify(locate));
    const index=new URL(locate.data.route,live.base).searchParams.get("offlinePath")??"";
    for(const seat of [0,1]){
      const a=await (await fetch(api(live.base,lazy,index,seat))).json();
      const b=await (await fetch(api(live.base,lazy,index,seat,true))).json();
      const old=await (await fetch(api(live.base,full,index,seat))).json();
      assert.equal(a.study.valueStatus,"deferred",JSON.stringify(a));
      assert.equal(b.study.valueStatus,"ready",JSON.stringify(b));
      assert.equal(a.study.absoluteReach,old.study.absoluteReach);
      // Both archive routes preserve the authoritative quality projection.
      // A lazy fixed-policy metrics response must not become a convergence claim.
      assert.ok(["unknown","met","unmet"].includes(a.quality?.state));
      assert.deepEqual(b.quality,a.quality);
      assert.ok(["unknown","met","unmet"].includes(old.quality?.state));
      for(const [i,x] of a.rows.entries()){
        const y=old.rows[i],z=b.rows[i];
        assert.equal(x.combo,y.combo);assert.equal(x.ownReachWeight,y.ownReachWeight);
        assert.deepEqual(x.allocation,y.allocation);assert.equal(x.evBb,null);assert.equal(z.evBb,y.evBb);assert.deepEqual(z.actionEvBb,y.actionEvBb);assert.equal(z.equity,y.equity);
      }
      records.push({path:nodePath,index,seat,reach:a.study.absoluteReach,rows:a.rows.length,cache:b.study.evaluation.cacheHit,quality:a.quality,legacyQuality:old.quality});
    }
  }
  // Both locale contexts render real physical river strategy and then metrics.
  const riverIndex=records.find(x=>x.path?.length===6).index;
  for(const locale of ["zh-CN","en"]){
    const c=await browser.newContext({viewport:{width:1366,height:850},locale});
    await c.addInitScript((l)=>localStorage.setItem("asksolver.ui.locale.v1",l),locale);
    const q=await c.newPage();q.on("pageerror",e=>errors.push(e.message));
    await q.goto(digestUrl(live.base,lazy,riverIndex));
    await q.locator('[data-policy-values="deferred"]').waitFor();
    const matrix=q.locator('[data-matrix-role="strategy"] button');assert.equal(await matrix.count(),169);
    assert.match(await q.locator('[data-policy-values="deferred"]').innerText(),locale==="en"?/Calculate EV/:/计算 EV/);
    await q.screenshot({path:join(out,"river-deferred-"+locale+".png")});
    await q.locator('[data-policy-values="deferred"]').click();
    await q.locator('[data-policy-values="ready"]').waitFor();
    await q.screenshot({path:join(out,"river-ready-"+locale+".png")});
    await c.close();
  }
  const gpage=await context.newPage();
  await gpage.goto(digestUrl(live.base,gpu));await gpage.locator('[data-policy-values="deferred"]').waitFor();
  assert.equal(await gpage.locator('[data-matrix-role="strategy"] button').count(),169);
  const g=await research("node.inspect",{studyId:gpu,path:[],includeValues:true});assert.equal(g.ok,true,JSON.stringify(g));
  assert.equal(g.data.valueStatus,"ready");
  await context.close();
  assert.deepEqual(errors,[]);
  // Restart runtime against same managed library. Values were not materialized;
  // new worker starts cold then same archive/node cache hit, not stale data.
  await live.runtime.close();
  live=await make();
  const reopened=await (await fetch(api(live.base,lazy,riverIndex,0))).json();
  assert.equal(reopened.study.valueStatus,"deferred");
  const cold=await (await fetch(api(live.base,lazy,riverIndex,0,true))).json();
  const warm=await (await fetch(api(live.base,lazy,riverIndex,1,true))).json();
  assert.equal(cold.study.evaluation.cacheHit,false);assert.equal(warm.study.evaluation.cacheHit,true);
  assert.equal(cold.study.evaluation.evaluatorSha256,warm.study.evaluation.evaluatorSha256);
  // Explicit trusted 1-byte evaluator budget, no machine load or mocked
  // response. Real Core resource refusal must leave 169 strategy cells and
  // a localized value-error state; neither EV nor EQ may turn into zero.
  await live.runtime.close();
  live=await make(1);
  const low=await browser.newPage({viewport:{width:1366,height:850},locale:"en"});
  await low.addInitScript(()=>localStorage.setItem("asksolver.ui.locale.v1","en"));
  low.on("pageerror",e=>errors.push(e.message));
  await low.goto(digestUrl(live.base,lazy));
  await low.locator('[data-policy-values="deferred"]').waitFor();
  await low.locator('[data-policy-values="deferred"]').click();
  await low.locator('[data-policy-values="error"]').waitFor();
  assert.match(await low.locator('[data-policy-values="error"]').innerText(),/Memory limit/);
  assert.equal(await low.locator('[data-matrix-role="strategy"] button').count(),169);
  await low.screenshot({path:join(out,"low-budget-en.png")});
  const lowState=await (await fetch(api(live.base,lazy,"",0))).json();
  assert.equal(lowState.study.valueStatus,"deferred");
  assert.ok(lowState.rows.every((row:any)=>row.evBb===null&&row.equity===null));
  await low.close();
  assert.deepEqual(errors,[]);
  await live.runtime.close();
  live=await make(undefined,false);
  const disabled=await (await fetch(live.base+"/api/compact",{method:"POST",headers:{"x-riverline-session":live.token},body:JSON.stringify({action:"list"})})).json();
  const disabledLazy=disabled.entries.find((r:any)=>r.receipt.manifestSha256===lazy);
  assert.equal(disabledLazy.available,false);assert.equal(disabledLazy.unsupportedProfile,true);
  const oldStillReadable=await (await fetch(api(live.base,full,"",0))).json();
  assert.ok(oldStillReadable.study.evBb.every((v:any)=>typeof v==="number"));
  assert.equal((await fetch(api(live.base,lazy,"",0))).ok,false);
  writeFileSync(join(out,"acceptance.json"),JSON.stringify({productBuild,coreCommit,oldCpuPin:cfg.pin,lazy,full,gpu,records,rootSource:root.study,errors,optOut:{legacyRead:true,policyDisabled:true},
    restart:{cold:cold.study.evaluation,warm:warm.study.evaluation},lowBudget:{matrixCells:169,values:"deferred",error:"POLICY_VALUE_RESOURCE_LIMIT"}},null,2));
  console.log("PASS",JSON.stringify({paths:records.length,errors}));
}finally{await browser?.close();await live.runtime.close();}
