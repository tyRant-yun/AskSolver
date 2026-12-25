import assert from "node:assert/strict";
import { once } from "node:events";
import { createHash } from "node:crypto";
import { existsSync,mkdirSync, readFileSync,writeFileSync } from "node:fs";
import { join,resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium,expect } from "@playwright/test";
import { startRuntime } from "../runtime/server.ts";
import { computeJobPath } from "../contracts/compute-jobs.ts";

const root=resolve(process.argv[2]),out=resolve(process.argv[3]);
mkdirSync(out,{recursive:true});
const location=join(out,"workspace");
assert(!existsSync(location),"Use a fresh isolated evidence directory");
const hash=p=>createHash("sha256").update(readFileSync(p)).digest("hex");
const options={serve:true,port:0,directory:location,workspaceId:"job-continuity-qa",
  compact:{root,pin:hash(join(root,"compact/manifest.json")),adapter:hash(join(root,"compact-entry.py"))}};
let runtime,browser;
const report={runs:[],screenshots:[]};
async function open(){
  runtime=startRuntime(options);if(!runtime.server.listening)await once(runtime.server,"listening");
  const base="http://127.0.0.1:"+runtime.server.address().port;
  const session=await(await fetch(base+"/api/analysis/session")).json();
  assert.equal(session.desktopComputeJobs,true);
  async function call(path,data){
    const response=await fetch(base+path,{method:"POST",headers:{"X-Riverline-Session":session.token},body:JSON.stringify(data)});
    const r=await response.json();
    assert(response.ok,JSON.stringify(r));return r;
  }
  return {base,call,list:()=>call(computeJobPath,{op:"list"})};
}
const input=(name)=>({action:"run",name,mode:"compact",bits:8,threads:1,rounds:1000,ms:5000,target:0,audit:false,
  frame:["riverline-current/2","2c,3d,7h","200","1000","100","AcAd:1,QcQd:0.5,AhAs:1,JcJd:0.5","KcKd:1,KhKd:0.5,TcTd:1,9h9s:0.5",
    "0/5000/-/-/-","0/-/-/-/-","0/-/-/-/-",""].join("\n")});
async function wait(api,id){for(let i=0;i<300;i++){const j=(await api.list()).jobs.find(j=>j.id===id);if(j?.status!=="running")return j;await sleep(100);}throw Error("timed out");}
try {
  let api=await open();
  browser=await chromium.launch({headless:true,channel:"msedge",args:["--disable-gpu"]});
  const page=await browser.newPage({viewport:{width:1366,height:768}});
  const errors=[];
  page.on("pageerror",e=>errors.push(String(e)));
  await page.addInitScript(()=>localStorage.setItem("asksolver.ui.locale.v1","en"));
  await page.goto(api.base+"/solver/real");
  await expect(page.getByRole("button",{name:"Local computations"})).toBeVisible();
  // Browser is real production frontend; run the small actual CPU through its exact API.
  const first=await api.call("/api/compact",input("Continuity genuine A"));
  assert(first.id);
  const denied=await fetch(api.base+computeJobPath,{method:"POST",body:JSON.stringify({op:"list"})});
  assert.equal(denied.status,403);
  await api.call(computeJobPath,{op:"cancel",id:"11111111-1111-4111-8111-111111111111"});
  assert.equal((await api.list()).jobs.find(j=>j.id===first.id).cancelRequested,false);
  await page.getByRole("button",{name:"Local computations"}).click();
  const a=page.locator('[data-job-id="'+first.id+'"]');
  await expect(a).toBeVisible();
  await expect(a).toContainText("Continuity genuine A");
  const seen=await a.getAttribute("data-job-status");
  report.firstSeen=seen;
  assert(["running","saved"].includes(seen),"An already-completed tiny job must not be represented as live");
  await page.screenshot({path:join(out,"en-running.png")});
  report.screenshots.push("en-running.png");
  await page.getByRole("button",{name:"Close computations"}).click();
  await page.getByRole("link",{name:"Practice",exact:true}).click();
  await expect(page).toHaveURL(/\/play/);
  await page.reload();
  await page.getByRole("button",{name:"Local computations"}).click();
  await expect(a).toBeVisible();
  report.afterReload=await a.getAttribute("data-job-status");
  assert(["running","saved"].includes(report.afterReload),"The exact job remains accessible whether still running or already saved");
  await page.screenshot({path:join(out,"en-reloaded.png")});
  report.screenshots.push("en-reloaded.png");
  const saved=await wait(api,first.id);
  assert.equal(saved.status,"saved",JSON.stringify(saved));
  assert.equal(saved.output.kind,"study");
  await expect(a).toHaveAttribute("data-job-status","saved",{timeout:15000});
  assert(page.url().endsWith("/play"),"completion must not auto-navigate from practice");
  await a.getByRole("button",{name:"Open result"}).click();
  await expect(page).toHaveURL(new RegExp("offlineStudy=study-"+saved.output.key));
  report.runs.push(saved);
  await page.screenshot({path:join(out,"en-result.png")});report.screenshots.push("en-result.png");
  await page.goto(api.base+"/play");
  // Change language the same way product users do through its stable locale storage.
  await page.evaluate(()=>localStorage.setItem("asksolver.ui.locale.v1","zh-CN"));
  // Remove prior init script for locale by new context.
  const zh=await browser.newPage({viewport:{width:1366,height:768}});
  await zh.addInitScript(()=>localStorage.setItem("asksolver.ui.locale.v1","zh-CN"));
  await zh.goto(api.base+"/play");
  await expect(zh.getByRole("button",{name:"本机计算任务"})).toBeVisible();
  const second=await api.call("/api/compact",input("Continuity genuine B"));
  await zh.getByRole("button",{name:"本机计算任务"}).click();
  const b=zh.locator('[data-job-id="'+second.id+'"]');
  await expect(b).toBeVisible();
  const cancelButton=b.getByRole("button",{name:"取消",exact:true});
  let clicked=false;
  if(await cancelButton.isVisible()){await cancelButton.click({timeout:1000}).then(()=>{clicked=true;},()=>{});}
  const cancelled=await wait(api,second.id);
  assert(["cancelled","saved"].includes(cancelled.status),JSON.stringify(cancelled));
  report.cancelClicked=clicked;
  report.cancellationObserved=cancelled.status==="cancelled";
  await expect(b).toHaveAttribute("data-job-status",cancelled.status,{timeout:15000});
  await zh.screenshot({path:join(out,"zh-cancelled.png")});report.screenshots.push("zh-cancelled.png");
  report.runs.push(cancelled);
  const invalid=await api.call("/api/compact",{...input("Continuity invalid"),rounds:1,
    frame:input("bad").frame.replace("2c,3d,7h","2c,2c,7h")});
  const failed=await wait(api,invalid.id);
  assert.equal(failed.status,"failed",JSON.stringify(failed));report.runs.push(failed);
  await zh.reload();
  await zh.getByRole("button",{name:"本机计算任务"}).click();
  const invalidRow=zh.locator('[data-job-id="'+invalid.id+'"]');
  await expect(invalidRow).toHaveAttribute("data-job-status","failed");
  await zh.screenshot({path:join(out,"zh-terminal.png")});report.screenshots.push("zh-terminal.png");
  await invalidRow.getByRole("button",{name:"打开研究库"}).click();
  await expect(zh).toHaveURL(/library=1/);
  await expect(zh.getByRole("tab",{name:"研究库",exact:true})).toBeVisible();
  await page.close();await zh.close();
  await runtime.close();runtime=undefined;
  api=await open();
  const history=(await api.list()).jobs;
  assert.equal(history.find(j=>j.id===first.id).output.key,saved.output.key);
  assert.equal(history.find(j=>j.id===second.id).status,cancelled.status);
  assert.equal(history.find(j=>j.id===invalid.id).status,"failed");
  report.historyReopened=true;report.pageErrors=errors;assert.deepEqual(errors,[]);
  writeFileSync(join(out,"report.json"),JSON.stringify(report,null,2));
}catch(error){report.error=String(error);writeFileSync(join(out,"report.json"),JSON.stringify(report,null,2));throw error;}
finally{await browser?.close();await runtime?.close();}
