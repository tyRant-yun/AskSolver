/** One real Workbench session over an independently verified wide archive.
 * Never copies/re-hashes the whole output, opens the original RLP, trains or
 * asks for a flop-root value. Product API chooses the physical legal paths.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync, lstatSync } from "node:fs";
import { join,resolve } from "node:path";
import { once } from "node:events";
import { execFileSync } from "node:child_process";
import { performance } from "node:perf_hooks";
import { chromium } from "playwright";
import { startRuntime } from "../runtime/server.ts";
const [core,archive,evidence,out,python]=process.argv.slice(2).map(x=>resolve(x));
mkdirSync(out,{recursive:true});
const directory=join(out,"profile");assert(!existsSync(directory),"fresh profile required");
const input=JSON.parse(readFileSync(evidence,"utf8"));
assert.equal(input.outcome,"saved-verified-strategy-opened");
assert.equal(input.verification.checksum,true);
assert.equal(input.verification.sourceUnchanged,true);
assert.equal(input.verification.rootMetricsMaterialized,false);
const id=input.identity.archiveManifestSha256;
const before=lstatSync(archive,{bigint:true});
assert.equal(before.size,BigInt(input.disk.finalBytes));
const stamp=(s:typeof before)=>[s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].map(String);
const build=JSON.parse(readFileSync(resolve("dist/build.json"),"utf8"));
assert.equal(build.dirty,false);
const rev=(cwd:string)=>execFileSync("git",["rev-parse","HEAD"],{cwd,encoding:"utf8"}).trim();
assert.equal(rev(process.cwd()),build.productCommit);
assert.equal(execFileSync("git",["status","--porcelain"],{cwd:core,encoding:"utf8"}).trim(),"");
const host={python,evaluationRoot:core,compact:true as const,metricDeadlineMs:20_000,metricBudgetBytes:256*1024**2};
const runtime=startRuntime({port:0,serve:true,directory,frontendDirectory:resolve("dist")});
await once(runtime.server,"listening");
const address=runtime.server.address();assert(address&&typeof address==="object");
const base="http://127.0.0.1:"+address.port;
const study="study-"+id;
const start=performance.now();
await runtime.service.real.offlineStudies.mountPreverifiedPolicy({archive,digest:id,label:"Verified T2 wide strategy",
  policySha256:input.identity.sourcePolicySha256,nodes:input.identity.physicalNodes,sourceManifestSha256:input.identity.sourceManifestSha256},host);
const mountMs=performance.now()-start;
const requests:any[]=[],records:any[]=[],errors:string[]=[];
const api=async(path:number[],seat?:number)=>{
  const q=new URLSearchParams({profile:"solutions",board:study,path:path.join(".")});if(seat!==undefined)q.set("player",String(seat));
  const begin=performance.now();
  const response=await fetch(base+"/api/analysis/offline-turn?"+q);
  const value=await response.json();
  assert.equal(response.ok,true,JSON.stringify(value).slice(0,400));
  assert.equal(value.identity,id);
  assert.equal(value.study.profile,"fixed-policy-lazy/1");
  assert.equal(value.study.valueStatus,"deferred");
  assert.ok(value.rows.every((r:any)=>r.evBb===null&&r.equity===null));
  return {value,ms:performance.now()-begin};
};
const key=(path:number[])=>base+"/solver/real?offlineProfile=solutions&offlineStudy="+study+"&offlinePath="+path.join(".");
const next=(view:any,kind:string)=>view.menu.find((m:any)=>m.kind===kind);
const physical=(view:any)=>view.study.path;
let browser;
try{
  browser=await chromium.launch({channel:"chrome",headless:true});
  const page=await browser.newPage({viewport:{width:1366,height:850},locale:"zh-CN"});
  await page.addInitScript(()=>localStorage.setItem("asksolver.ui.locale.v1","zh-CN"));
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>{if(r.url().includes("/api/analysis/offline-turn")&&r.url().includes("values=1"))requests.push(r.url())});
  page.setDefaultTimeout(30_000);
  const open=async(path:number[],name:string)=>{
    const begin=performance.now();
    await page.goto(key(path));
    await page.locator('[data-policy-values="deferred"]').waitFor();
    const cells=await page.locator('[data-matrix-role="strategy"] button').count();assert.equal(cells,169);
    const renderMs=performance.now()-begin;
    const {value,ms}=await api(path);
    assert.equal(value.study.provenance.nodes,input.identity.physicalNodes);
    records.push({name,physical:physical(value),path:[...path],renderMs,apiWarmMs:ms,reach:value.study.absoluteReach,rows:value.rows.length,cells});
    await page.screenshot({path:join(out,name+"-strategy.png")});
    return value;
  };
  let path:number[]=[];
  const root=await open(path,"flop");
  assert.equal(root.publicBoard.length,3);assert.equal(root.study.absoluteReach,1);
  assert.deepEqual(requests,[],"No values requested during root strategy view");
  // Follow the real action card on screen once; then use the authenticated
  // menus to construct the same deep links that AI node.locate uses.
  const a=next(root,"Check");assert(a);
  await page.locator(".rl-choice").nth(a.index).getByRole("button").last().click();
  path.push(a.index);
  await page.waitForURL(u=>u.searchParams.get("offlinePath")===path.join("."));
  await page.locator('[data-policy-values="deferred"]').waitFor();
  const ip=(await api(path)).value;
  const check=next(ip,"Check");assert(check);path.push(check.index);
  const flopChance=(await api(path)).value;assert.equal(flopChance.kind,"chance");
  const card=flopChance.menu.find((m:any)=>m.card&&m.frequency>0);assert(card);
  path.push(card.index);
  const turn=await open(path,"turn");
  assert.equal(turn.publicBoard.length,4);
  const turnPath=[...path];
  const tcheck=next(turn,"Check");assert(tcheck);path.push(tcheck.index);
  const tip=(await api(path)).value;
  const ticheck=next(tip,"Check");assert(ticheck);path.push(ticheck.index);
  const riverChance=(await api(path)).value;assert.equal(riverChance.kind,"chance");
  const river=riverChance.menu.find((m:any)=>m.card&&m.frequency>0);assert(river);
  path.push(river.index);
  const rv=await open(path,"river");assert.equal(rv.publicBoard.length,5);
  assert.deepEqual(requests,[]);
  const evalNode=async(name:string,path:number[],view:any)=>{
    const begin=performance.now();
    const expected=page.waitForResponse(r=>r.url().includes("values=1")&&new URL(r.url()).searchParams.get("path")===path.join("."));
    await page.locator('[data-policy-values="deferred"]').click();
    const response=await expected;const result=await response.json();
    await page.locator('[data-policy-values="ready"],[data-policy-values="error"]').waitFor();
    assert.equal(await page.locator('[data-matrix-role="strategy"] button').count(),169);
    const state=response.ok()?"ready":"error";
    if(state==="ready"){assert.equal(result.study.valueStatus,"ready");assert.equal(result.study.evaluation.archiveSha256,id);
      assert.equal(result.study.absoluteReach,view.study.absoluteReach);
      assert.equal(result.publicBoard.join(),view.publicBoard.join());
      assert.deepEqual(result.rows.map((r:any)=>r.allocation),view.rows.map((r:any)=>r.allocation));
      assert.ok(result.rows.some((r:any)=>r.compatibleMass>0&&r.evBb!==null&&r.equity!==null));}
    else assert.equal(await page.locator('[data-policy-values="error"]').count(),1);
    records.push({name,physical:physical(view),path:[...path],state,ms:performance.now()-begin,
        evaluation:response.ok()?result.study.evaluation:undefined,error:response.ok()?undefined:result.code});
    await page.screenshot({path:join(out,name+"-values.png")});
    return state;
  };
  await evalNode("river",path,rv);
  // Bounded turn continuation: highest positively reached wager/raise.
  // Stop at all-in facing fold/call, with no future betting. If not found,
  // report the unavailable path instead of launching an arbitrary wide root.
  path=[...turnPath];let candidate=turn;let jam=false;
  for(let i=0;i<5;i++){
    if(candidate.kind!=="decision")break;
    const aggressive=candidate.menu.filter((m:any)=>m.sizeCbb>0&&m.frequency>0).sort((a:any,b:any)=>b.sizeCbb-a.sizeCbb);
    if(!aggressive.length)break;
    const move=aggressive[0];path.push(move.index);
    candidate=(await api(path)).value;
    if(move.action.startsWith("AllIn")&&candidate.menu.every((m:any)=>m.kind==="Fold"||m.kind==="Call")&&candidate.study.absoluteReach>0){jam=true;break;}
  }
  if(jam){
    const targeted=await open(path,"turn-facing-jam");
    await evalNode("turn-facing-jam",path,targeted);
  }else records.push({name:"turn-facing-jam",state:"not-found-positive-reach",reason:"avoid unbounded turn or root evaluation"});
  assert(requests.every(url=>new URL(url).searchParams.get("path")!==""));
  assert.deepEqual(errors,[]);
  writeFileSync(join(out,"acceptance.json"),JSON.stringify({build,coreCommit:rev(core),manifest:id,
    inputEvidence:input.runId,physicalNodes:input.identity.physicalNodes,widths:input.identity.widths,
    mountMs,records,requests,errors,unchanged:stampsSame()},null,2));
  console.log("WIDE PASS",JSON.stringify({mountMs,records,unchanged:stampsSame()}));
}finally{await browser?.close();await runtime.close();assert(stampsSame(),"Archive changed");}
function stampsSame(){return JSON.stringify(stamp(lstatSync(archive,{bigint:true})))===JSON.stringify(stamp(before))}
