import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { fork } from "node:child_process";
import { once } from "node:events";
import {copyFileSync, mkdirSync,mkdtempSync,readFileSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {test} from "node:test";
import {chromium} from "@playwright/test";
import {startRuntime} from "../../runtime/server.ts";
import {bindParallelCpu} from "../../runtime/engines/native-distribution.ts";
import {engineCommit} from "../../contracts/solver/engine.ts";
import {rmSync} from "node:fs";
const parallelRoot=process.env.RIVERLINE_TEST_PARALLEL_ROOT;
const exe=process.env.RIVERLINE_TEST_INDEPENDENT_EXE, sourceCommit=process.env.RIVERLINE_TEST_INDEPENDENT_COMMIT;
const sha=x=>createHash("sha256").update(x).digest("hex");

test("original /solver/real API uses selected desktop CPU: solve, query, save, cancel, reopen",{skip:!exe||!sourceCommit,timeout:120_000},async(t)=>{
  const root=mkdtempSync(join(tmpdir(),"riverline-original-workbench-independent-"));
  t.after(()=>rmSync(root,{recursive:true,force:true,maxRetries:3}));
  const payload=readFileSync(exe);
  let config;
  if(parallelRoot){
    bindParallelCpu(parallelRoot,{sourceCommit,manifestSha256:sha(readFileSync(join(parallelRoot,"solver-manifest.json")))});
    config={parallelProduct:true};
  }else{
  const file="riverline-independent.exe";
  copyFileSync(exe,join(root,file));
  const manifest=JSON.stringify({schema:"riverline-independent-distribution/1",target:"x86_64-pc-windows-msvc",sourceCommit,
    payload:{file,bytes:payload.length,sha256:sha(payload)}});
  writeFileSync(join(root,"independent-solver-manifest.json"),manifest);
  config={independentProduct:{installRoot:root,pin:{sourceCommit,manifestSha256:sha(manifest)}}};
  }
  const starter=process.env.RIVERLINE_TEST_STARTER;
  const options={port:0,serve:true,directory:join(root,"data"),
    workspaceId:starter?"independent-original-hu-cpu-desktop":"independent-original-hu-test",
    ...config,packagedStarter:starter};
  let server,base,browser;
  async function start(){
    server=startRuntime(options);
    await once(server.server,"listening");
    base="http://127.0.0.1:"+server.server.address().port;
  }
  async function call(tool,input={}){
    const session=await (await fetch(base+"/api/analysis/session")).json();
    const r=await (await fetch(base+"/api/analysis/call",{method:"POST",headers:{"content-type":"application/json","x-riverline-session":session.token},
      body:JSON.stringify({tool,input:{workspaceId:options.workspaceId,requestId:randomUUID(),expectedRevision:session.revision,...input}})})).json();
    assert.equal(r.ok,true,JSON.stringify(r));
    return r.data;
  }
  async function wait(id){
    for(let n=0;n<1600;n++){
      const job=await call("real_analysis_get",{jobId:id});
      if(["completed","failed","cancelled","interrupted"].includes(job.status))return job;
      await new Promise(r=>setTimeout(r,40));
    }
    throw Error("native job did not stop");
  }
  const seat=(bet="")=>({bet,raise:""});
  try{
    await start();
    const c=await call("real_case_create",{name:"Original HU integration",board:["2c","3d","7h","9s"],pot:200,stack:300,betPercent:"50",
      turn:{kind:"hu-general-postflop/8",streetMenus:{flop:[seat(),seat()],turn:[seat("50%"),seat()],river:[seat("50%"),seat()]}},
      ranges:[{AcAd:10000,QcQd:5000},{KcKd:10000,AcKs:2500}]});
    const s=await call("real_spec_create",{caseId:c.ref.id,targetNashConvPotFraction:0.002,maxSeconds:30});
    assert.equal(s.engineCommit,parallelRoot?engineCommit:sourceCommit);
    assert.equal(s.algorithm,parallelRoot?"upstream-dcfr-gamma3-v1":"riverline-independent-cpu-v1");
    const pre=await call("real_preflight",{specId:s.ref.id});
    assert.equal(pre.supported,true,JSON.stringify(pre));
    const running=await call("real_analysis_start",{specId:s.ref.id});
    const done=await wait(running.ref.id);
    assert.equal(done.status,"completed",done.error);
    assert.equal(done.binaryHash,sha(payload));
    assert.ok(done.exploitabilityBb<=0.002);
    const query={solutionId:done.result.id,path:[],player:0};
    const original=await call("real_turn_solution_query",query);
    assert.equal(original.solution.id,done.result.id);
    assert.equal(original.node.kind,"decision");
    assert.ok(original.items.length>0&&original.items.every(x=>Number.isFinite(x.evBb)));
    const street=await call("real_turn_solution_query",{...query,path:[{kind:"action",index:0},{kind:"action",index:0}]});
    assert.equal(street.node.kind,"chance");
    assert.equal(street.node.chanceCards.length,48);
    const flop=await call("real_case_create",{name:"Original HU three street",board:["2c","3d","7h"],pot:200,stack:300,betPercent:"50",
      turn:{kind:"hu-general-postflop/8",streetMenus:{flop:[seat("50%"),{bet:"",raise:parallelRoot?"50%":"@1:50%"}],turn:[seat("25%"),seat()],river:[seat("25%"),seat()]}},
      ranges:[{AcAd:10000,QcQd:5000,"9c9d":4000,"8h8s":9000},{KcKd:10000,AcKs:2500,JcJd:5000,"6h6s":6000}]});
    const flopSpec=await call("real_spec_create",{caseId:flop.ref.id,targetNashConvPotFraction:0.002,maxSeconds:90});
    const flopJob=await call("real_analysis_start",{specId:flopSpec.ref.id});
    const flopDone=await wait(flopJob.ref.id);
    assert.equal(flopDone.status,"completed",flopDone.error);
    assert.ok(flopDone.exploitabilityBb<=0.002);
    const path=[{kind:"action",index:0},{kind:"action",index:0},{kind:"deal",card:"4s"},
      {kind:"action",index:0},{kind:"action",index:0},{kind:"deal",card:"5s"}];
    const riverQuery={solutionId:flopDone.result.id,player:1,path};
    const river=await call("real_turn_solution_query",riverQuery);
    assert.deepEqual(river.node.board,["2c","3d","7h","4s","5s"]);
    const raiseNode=await call("real_turn_solution_query",{...riverQuery,path:[{kind:"action",index:1}]});
    assert.equal(raiseNode.node.actions.length,3);
    const study=await call("real_study_save",{name:"Original HU study",input:{draft:{name:"Original HU integration"}}});
    await call("real_browse_save",{view:{solution:done.result,path:[],turnPath:[],labels:[],player:0,hand:"",hero:"AdAc",metric:"ev",showAll:false,offset:0}});
    const cancelCase=await call("real_case_create",{name:"Original HU cancel",board:["2c","3d","7h"],pot:200,stack:300,betPercent:"50",
      turn:{kind:"hu-general-postflop/8",streetMenus:{flop:[seat("50%"),seat()],turn:[seat("25%"),seat()],river:[seat("25%"),seat()]}},
      ranges:[{AcAd:10000,QcQd:5000},{KcKd:10000,AcKs:2500}]});
    const cancelSpec=await call("real_spec_create",{caseId:cancelCase.ref.id,maxIterations:400,targetNashConvPotFraction:0.00000001,maxSeconds:30});
    const pending=await call("real_analysis_start",{specId:cancelSpec.ref.id});
    await call("real_analysis_cancel",{jobId:pending.ref.id});
    const stopped=await wait(pending.ref.id);
    assert.equal(stopped.status,"cancelled");
    assert.equal(stopped.result,undefined);
    await server.close();server=undefined;
    await start();
    assert.deepEqual(await call("real_turn_solution_query",query),original);
    assert.deepEqual(await call("real_turn_solution_query",riverQuery),river);
    assert.ok(await call("real_study_get",{studyId:study.id}));
    const exePath=process.env.RIVERLINE_TEST_CHROMIUM;
    if(exePath){
      browser=await chromium.launch({headless:true,executablePath:exePath});
      const page=await browser.newPage();
      const uri=base+"/solver/real?case="+c.ref.id+"&job="+done.ref.id;
      const queried=page.waitForResponse(async response=>{
        if(!response.url().endsWith("/api/analysis/call"))return false;
        const body=response.request().postDataJSON();
        if(body?.tool!=="real_turn_solution_query")return false;
        const r=await response.json();
        return r.ok&&r.data?.solution?.id===done.result.id;
      });
      const response=await page.goto(uri);
      assert.equal(response.status(),200);
      assert.equal(new URL(page.url()).pathname,"/solver/real");
      await page.locator("#root > *").first().waitFor({timeout:15000});
      await queried;
      await page.locator(".hu-research-workbench").waitFor({timeout:15000});
      assert.equal(await page.locator(".hu-research-workbench .hu-path").count(),1);
      assert.equal(await page.locator(".hu-research-workbench .hu-center").count(),1);
      assert.equal(await page.locator(".hu-research-workbench .hu-right").count(),1);
      const screenshotDirectory=process.env.RIVERLINE_BASELINE_QA_SCREENSHOTS;
      if(screenshotDirectory) {
        mkdirSync(screenshotDirectory,{recursive:true});
        await page.screenshot({path:join(screenshotDirectory,"research.png"),fullPage:true});
      }
      await page.goto(base+"/solver/real?new=1");
      const setup = page.locator(".study-editor");
      await setup.getByLabel("公共牌", {exact:true}).fill("2c 3d 7h 9s Jc");
      await setup.getByLabel("根底池 bb",{exact:true}).fill("2");
      await setup.getByLabel("有效后手 bb",{exact:true}).fill("10");
      for (const [seat, hand] of [["OOP","AcAd:100\\nQcQd:50"],["IP","KcKd:100"]]) {
        await setup.locator(".study-range-switch button").filter({hasText:seat}).click();
        const raw = setup.locator(".study-range-raw:visible");
        await raw.locator("summary").click();
        await raw.locator("textarea").fill(hand);
      }
      await setup.getByRole("tab",{name:"计算",exact:true}).click();
      await page.getByRole("button",{name:"保存输入并预检"}).click();
      await page.getByText("输入检查通过",{exact:true}).waitFor({timeout:12000});
      assert.ok(!(await page.locator("body").innerText()).includes("NaN MiB"));
      await page.getByRole("button",{name:"开始分析",exact:true}).click();
      await page.locator(".hu-research-workbench").waitFor({timeout:12000});
      const play=await page.goto(base+"/play");
      assert.equal(play.status(),200);
      assert.equal(new URL(page.url()).pathname,"/play");
      await page.locator('[data-players="2"]').waitFor({timeout:15000});
      await page.getByRole("heading",{name:"单挑练习"}).waitFor({timeout:15000});
      if(screenshotDirectory) await page.screenshot({path:join(screenshotDirectory,"practice.png"),fullPage:true});
      if(starter){
        const reference=(await (await fetch(base+"/api/analysis/reference-catalog")).json()).reference;
        assert.ok(reference?.url,JSON.stringify(reference));
        await page.goto(base+"/solver/real?new=1");
        await page.getByRole("button",{name:"打开研究",exact:true}).click();
        const referenceErrors=[]; page.on("response",async response=>{if(response.url().includes("/api/analysis/reference/call")){try{const r=await response.json(); if(!r.ok)referenceErrors.push([response.request().postDataJSON().tool,r]);}catch{}}});
        const shortcut=()=>page.getByRole("link",{name:/^打开入门解库/});
        const catalogLink=page.getByRole("dialog",{name:"打开研究面板"}).getByRole("link",{name:/^入门解库/});
        await catalogLink.waitFor({timeout:10000});
        assert.equal(await catalogLink.getAttribute("href"),reference.url);
        const assertStarterOpened=async()=>{
          await page.waitForURL(/reference=hu-v1/);
          await page.locator(".hu-research-workbench").waitFor({timeout:7000}).catch(async error=>{throw Error(String(error)+"\n"+JSON.stringify(referenceErrors)+"\n"+(await page.locator("body").innerText()).slice(0,1800));});
        };
        await catalogLink.click();
        await assertStarterOpened();
        await page.goto(base+"/solver/real?new=1");
        await shortcut().waitFor({timeout:10000});
        assert.equal(await shortcut().getAttribute("href"),reference.url);
        await shortcut().click();
        await assertStarterOpened();
        assert.equal((await page.request.get(base+"/quick-start/index.html")).status(),200);
        const ranges=await page.request.get(base+"/quick-start/basic-ranges.txt");
        assert.match(await ranges.text(),/AcAd:100/);
      }
      await page.close();
    }
  }finally{
    await browser?.close();
    await server?.close();
  }
});


test("explicit original-product launcher keeps the real route, not the QA redirect",{skip:!exe||!sourceCommit,timeout:25_000},async(t)=>{
  const root=mkdtempSync(join(tmpdir(),"riverline-product-launch-"));
  t.after(()=>rmSync(root,{recursive:true,force:true,maxRetries:3}));
  const install=join(root,"native");
  mkdirSync(install);
  const file="riverline-independent.exe";
  copyFileSync(exe,join(install,file));
  const raw=readFileSync(exe);
  const manifest=JSON.stringify({schema:"riverline-independent-distribution/1",target:"x86_64-pc-windows-msvc",sourceCommit,
    payload:{file,bytes:raw.length,sha256:sha(raw)}});
  writeFileSync(join(install,"independent-solver-manifest.json"),manifest);
  const config=join(root,"launch.json");
  writeFileSync(config,JSON.stringify({schema:parallelRoot?"riverline-parallel-launch/1":"riverline-independent-review-launch/1",profile:"test",installRoot:parallelRoot||install,
    pin:{sourceCommit,manifestSha256:sha(parallelRoot?readFileSync(join(parallelRoot,"solver-manifest.json")):manifest)}}));
  const child=fork("runtime/server.ts",["--independent-product-config",config],{
    execArgv:["--import","tsx"],env:{...process.env,RIVERLINE_PORT:"0"},stdio:["ignore","pipe","pipe","ipc"],windowsHide:true
  });
  let stderr="";
  child.stderr.on("data",c=>stderr+=c);
  try{
    const [ready]=await Promise.race([once(child,"message"),once(child,"exit").then(()=>{throw Error(stderr)})]);
    assert.equal(ready.ready,true);
    const res=await fetch("http://127.0.0.1:"+ready.port+"/solver/real",{redirect:"manual"});
    assert.equal(res.status,200);
    assert.equal(res.headers.get("location"),null);
  }finally{
    if(child.exitCode===null){ const closed=once(child,"exit"); child.kill(); await closed; }
  }
});
