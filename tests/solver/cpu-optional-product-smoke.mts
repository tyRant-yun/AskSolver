/* Opt-in real staged CPU, actual Product desktop API, archive and cold workbench.
 * Requires matching local Core pins and built VITE_COMPACT_TRIAL=1 frontend.
 * Exactly one tiny solve. No GPU, external provider or user data. */
import { startRuntime } from "../../runtime/server.ts";
import { chromium } from "playwright";
import { once } from "node:events";
import { createHash, randomUUID } from "node:crypto";
import {readFileSync,writeFileSync,mkdirSync,copyFileSync} from "node:fs";
import {join,resolve,relative,isAbsolute} from "node:path";
import {setTimeout as sleep} from "node:timers/promises";
import assert from "node:assert/strict";
const root=process.env.CPU_OPTIONAL_STAGE!, output=process.env.CPU_OPTIONAL_OUTPUT!;
if(!root||!output)throw Error("Set isolated CPU_OPTIONAL_STAGE and CPU_OPTIONAL_OUTPUT");
const sha=(p:string)=>createHash("sha256").update(readFileSync(p)).digest("hex");
const priorPath=process.env.CPU_OPTIONAL_RESUME;
const prior=priorPath?JSON.parse(readFileSync(priorPath,"utf8")):undefined;
const data=prior?.data??resolve(output,"data-"+randomUUID());
const relativeData=relative(resolve(output),resolve(data));
assert(/^data-[0-9a-f-]{36}$/.test(relativeData)&&!isAbsolute(relativeData),"Use isolated evidence data only");
mkdirSync(data,{recursive:true});
copyFileSync(resolve("desktop/compact-entry.py"),join(root,"compact-entry.py"));
const compact={root,pin:sha(join(root,"compact/manifest.json")),adapter:sha(join(root,"compact-entry.py"))};
const records:Record<string,unknown>={manifestSha256:compact.pin,adapterSha256:compact.adapter,
  coverage:"real Product runtime and staged native, CPU-only runtime, browser archive; no Windows launcher upgrade",
  data,solveCount:0,...prior};
delete records.error; records.pass=false; records.coldNodes=[];
if(prior){assert.equal(prior.manifestSha256,compact.pin);assert.equal(prior.adapterSha256,compact.adapter);assert.equal(prior.run?.stage,"saved");}
const original=globalThis.fetch.bind(globalThis);
globalThis.fetch=(input,init)=>{
  const u=new URL(typeof input==="string"?input:input instanceof URL?input.href:input.url);
  assert(["127.0.0.1","localhost"].includes(u.hostname),"No external provider");
  return original(input,init);
};
process.env.PYTHONDONTWRITEBYTECODE="1";
let runtime:ReturnType<typeof startRuntime>|undefined, browser:Awaited<ReturnType<typeof chromium.launch>>|undefined;
let token="",base="";
const errors:string[]=[];
async function boot(){
  runtime=startRuntime({directory:data,port:0,serve:true,desktopUiCulture:"en",compact});
  await once(runtime.server,"listening");
  const address=runtime.server.address();assert(address&&typeof address!=="string");base="http://127.0.0.1:"+address.port;
  token=(await (await fetch(base+"/api/analysis/session")).json()).token;
}
async function call(action:string,input:object={}){
  const r=await fetch(base+"/api/compact",{method:"POST",headers:{"x-riverline-session":token},body:JSON.stringify({action,...input})});
  const q=await r.json();assert(r.ok,JSON.stringify(q));return q;
}
async function research(tool:string,input:object){
  const r=await fetch(base+"/api/research",{method:"POST",headers:{"x-riverline-session":token,"content-type":"application/json"},body:JSON.stringify({tool,input})});
  const q=await r.json();assert(r.ok&&q.ok,JSON.stringify(q));return q.data;
}
async function finish(q:any){
  const stages=new Set<string>();
  for(let i=0;i<600;i++){
    stages.add(q.stage);
    if(["planned","failed","saved"].includes(q.stage))return {...q,stages:[...stages]};
    await sleep(100);q=await call("status",{owner:"desktop",id:q.id});
  }
  throw Error("CPU job timeout");
}
try{
  await boot();
  let q:any=prior?.run;
  if(!prior){
  const features=await call("capabilities");
  assert.equal(features.nativeFreeze,"physical-average-native/1");
  assert.equal(features.adaptiveCadence,"compact-quality-cadence/1");
  records.features=features;
  const frame=["riverline-current/2","2c,7d,Jh",500,1000,100,
    "AcAd:1,QcQd:1","KcKd:1,AsAh:1",
    "0/-/-/-/-","0/-/-/-/-","0/5000/-/-/-",""].join("\n");
  const settings={frame,mode:"compact",bits:16,threads:1,rounds:8,ms:10000,target:0.5,name:"CPU optional smoke"};
  for(const [label,options] of Object.entries({legacy:{},packed:{nativeExport:true},adaptive:{qualityCadence:{profile:"adaptive-v1",maxGap:50}},both:{nativeExport:true,qualityCadence:{profile:"adaptive-v1",maxGap:50}}})){
    const p=await finish(await call("plan",{...settings,...options}));
    assert.equal(p.stage,"planned",JSON.stringify(p));
    assert.deepEqual(p.plan.blocked,[]);assert(p.plan.nodes<30000,"unexpected large tree");
    (records.plans??={});
    (records.plans as Record<string,unknown>)[label]=p.plan;
  }
  records.solveCount=1;
  q=await finish(await call("run",{...settings,nativeExport:true,qualityCadence:{profile:"adaptive-v1",maxGap:50}}));
  records.run=q;
  }
  assert.equal(q.stage,"saved",JSON.stringify(q));
  assert.equal(q.receipt.policySourceEncoding,"physical-average-native/1");
  assert.equal(q.receipt.nativePolicy.bits,16);
  assert.equal(q.receipt.nativeFreezeRead.nativeSpoolBytes*2,q.receipt.nativeFreezeRead.logicalSpoolBytes);
  assert.equal(q.receipt.qualityCadence.profile,"adaptive-v1");
  assert.equal(q.receipt.qualityCadence.finalCheckedRound,q.receipt.rounds);
  assert.equal(q.receipt.targetCbb,0.5);
  const studyId=q.key;
  const path=[[],[0,0,"9s"],[0,0,"9s",0,0,"4c"]];
  if(!prior){await runtime!.close();runtime=undefined;await boot();}
  browser=await chromium.launch({channel:"msedge",headless:true});
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  await page.route("**/*",r=>{
    const u=new URL(r.request().url());
    return ["127.0.0.1","localhost"].includes(u.hostname)||["blob:","data:"].includes(u.protocol)?r.continue():r.abort();
  });
  page.on("pageerror",e=>errors.push(e.message));
  for(const p of path){
    const node=await research("node.inspect",{studyId,path:p});
    assert.equal(node.board.length,p.length===0?3:p.length===3?4:5);
    const combo=await research("combo.inspect",{studyId,path:p,seat:0,combo:"AcAd"});
    assert.notEqual(combo.ev,null);
    const loc=await research("node.locate",{studyId,path:p});
    await page.goto(base+loc.route);
    await page.locator(".hu-research-workbench").waitFor({timeout:30000});
    await page.getByRole("button",{name:"AA",exact:true}).first().waitFor({timeout:30000});
    await page.screenshot({path:join(output,"cold-"+node.board.length+"cards.png")});
    (records.coldNodes??=[]);(records.coldNodes as unknown[]).push({path:p,board:node.board,actions:node.actions,combo:{ev:combo.ev,strategy:combo.strategy},assessment:node.assessment});
  }
  if(process.env.CPU_OPTIONAL_UI==="1"){
    await page.goto(base+"/solver/real?new=1");
    const editor=page.locator(".study-editor"); await editor.waitFor({timeout:20000});
    const board=editor.getByRole("textbox",{name:/board/i}); await board.first().fill("2c 7d Jh");
    await editor.getByRole("tab").last().click();
    const native=editor.getByRole("checkbox",{name:"Native-width freeze (lossless)"});
    const cadence=editor.getByRole("checkbox",{name:"Adaptive quality checks (experimental)"});
    await native.waitFor({timeout:20000}); await cadence.waitFor({timeout:20000});
    assert.equal(await native.isChecked(),false);assert.equal(await cadence.isChecked(),false);
    await page.screenshot({path:join(output,"native-adaptive-setup-default.png")});
    records.ui={nativeDefault:await native.isChecked(),adaptiveDefault:await cadence.isChecked(),nativeEnabled:await native.isEnabled(),adaptiveEnabled:await cadence.isEnabled()};
  }
  assert.deepEqual(errors,[]);
  records.pass=true;
}catch(e){records.error=String(e);throw e;}
finally{
  records.pageErrors=errors;
  writeFileSync(join(output,"cpu-optional-product-smoke.json"),JSON.stringify(records,null,2));
  await browser?.close();await runtime?.close();
}
