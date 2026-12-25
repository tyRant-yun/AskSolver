/** Joined UI -> authenticated real HTTP route -> residentApi -> pinned child
 * protocol fixture. The worker does not open CUDA or run training.
 * The supplied compact stage is read only; all state is private to out. */
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve,join,dirname,basename } from "node:path";
import { once } from "node:events";
import { startRuntime } from "../../runtime/server.ts";
import { mainlineWorkerSource,mainlineModules } from "../../contracts/solver/resident-worker-pin.ts";
import { chromium } from "@playwright/test";

const out=resolve(process.argv[2]),root=resolve(process.argv[3]),py=join(root,"compact/python/python.exe");
assert(process.platform==="win32","Pinned worker verification is Windows-only.");
mkdirSync(out,{recursive:true});
const installRoot=join(out,"fixture-install"),workerRoot=join(installRoot,"gpu/cuda/worker");
const worker=join(workerRoot,"worker.py");
const scenarioFile=join(workerRoot,"scenario.json"),workerLog=join(workerRoot,"invocations.jsonl");
const make=(file:string,contents:string)=>{mkdirSync(dirname(file),{recursive:true});writeFileSync(file,contents);return file;};
const sha=(data:Buffer|string)=>createHash("sha256").update(data).digest("hex");
const hash=(file:string)=>sha(readFileSync(file));
const source=[
 "import sys,json,hashlib,pathlib",
 "def main():",
 "    here=pathlib.Path(__file__).parent",
 "    args=sys.argv[2:]",
 "    mode=args[args.index('--direct-study')+1] if '--direct-study' in args else ('legacyfull' if '--direct-full' in args else 'rlp')",
 "    with (here/'invocations.jsonl').open('a') as f: f.write(json.dumps({'command':sys.argv[1],'mode':mode})+'\\n')",
 "    assert sys.argv[1]=='preflight', 'fixture forbids training or any other operation'",
 "    scenario=json.loads((here/'scenario.json').read_text())['scenario']",
 "    m=1048576; cap=int(args[args.index('--cap')+1])",
 "    free=(14000 if scenario=='cap' else 6500)*m",
 "    required=(9000 if scenario=='cap' else 7384 if scenario=='free' else 5000 if scenario=='pass' else 11000)*m",
 "    ok=scenario=='pass'",
 "    result={'protocol':'riverline-cuda-worker/1','ok':ok,'inputSha256':hashlib.sha256(open(args[0],'rb').read()).hexdigest(),'publicNodes':123456,'limitBytes':cap,'availableBytes':min(cap,free-512*m),'estimatedGpuBufferBytes':required-384*m,'runtimeMarginBytes':384*m,'reserveBytes':512*m,'fp32TableBytes':2048*m,'device':{'cudaFreeBytes':free+128*m,'nvmlFreeBytes':free,'uuid':'fixture'},'policyExport':'physical-pipeline/1','trainingLayout':{'version':'resident-dcfr-layout/1','turnRiverStorage':'e6m9-weyl/1','archiveAverageEncoding':'little-endian-fp32','residentTableBytes':768*m,'physicalPolicyBytes':1024*m}}",
 "    result.update({'admission':'estimated'} if ok else {'code':'gpu-out-of-memory'})",
 "    if mode in ['full','standard','compact']: result.update(policyExport='gpu-native-frozen-s3/1',requestedMode=mode,encoderSha256='a'*64,hostAvailable={'commit':16<<30,'ram':16<<30},studyPlan={'mode':mode,'archiveEstimateBytes':600*m,'nativeStagingUpperBytes':m,'estimatedTemporaryPeakBytes':601*m,'physicalPolicyBytes':1024,'reopenHostEstimateBytes':m,'encoderWorkers':1})",
 "    if mode=='legacyfull': result.update(policyExport='gpu-direct-full/1',encoderSha256='a'*64,hostAvailable={'commit':16<<30,'ram':16<<30},fullPlan={'archiveBytes':600*m,'taskBytes':m,'reserveBytes':m})",
 "    if scenario=='invalid': del result['device']",
 "    if scenario=='timeout': result={'protocol':'riverline-cuda-worker/1','ok':False,'code':'timeout','message':'preflight deadline exceeded'}",
 "    if scenario=='device': result={'protocol':'riverline-cuda-worker/1','ok':False,'code':'device-error','message':'CUDA_ERROR_NO_DEVICE'}",
 "    if scenario=='unknown': result={'protocol':'riverline-cuda-worker/1','ok':False,'code':'unclassified-error'}",
 "    print(json.dumps(result)); return 0 if ok else 1",
].join("\n");
const moduleFiles=mainlineModules.map(stem=>make(join(workerRoot,stem+".py"),stem==="worker"?source:"# fixture only"));
mkdirSync(join(workerRoot,"kernels"));
const dll=make(join(installRoot,"gpu/target/resident/resident.dll"),"fixture"),packed=make(join(workerRoot,"packed_native.py"),"# fixture");
const deps=["gpu/cuda/worker/packed_native.py","study-runtime/study/gpu_frozen.py","study-runtime/study/frozen_source.py","study-runtime/study/storage_target.py"];
const files=deps.map(path=>({path,sha256:hash(path===deps[0]?packed:make(join(installRoot,path),"# fixture"))}));
const build=(input:string[])=>{const h=createHash("sha256");for(const file of [...input].sort())h.update(basename(file)+"\0").update(createHash("sha256").update(readFileSync(file)).digest());return h.digest("hex");};
const profiles=["s3-valued-full/1","s3-valued-standard/1","s3-valued-compact/1"] as const;
const install={python:py,worker,buildSha256:build([...moduleFiles,dll]),sourceCommit:mainlineWorkerSource,evaluationRoot:join(root,"study-runtime"),storageTargets:{protocol:"asksolver-storage-target/1" as const,sourceCommit:mainlineWorkerSource,buildSha256:build([...moduleFiles,dll,packed]),profiles:[...profiles],files}};
const data=join(out,"profile"),compact={root,pin:hash(join(root,"compact/manifest.json")),adapter:hash(join(root,"compact-entry.py"))};
const rt=startRuntime({directory:data,port:0,workspaceId:"local",serve:true,compact,residentFlop:install});
await once(rt.server,"listening");
const addr=rt.server.address();assert(addr&&typeof addr==="object");
const base="http://127.0.0.1:"+addr.port;
const records:unknown[]=[],errors:string[]=[];
let browser:Awaited<ReturnType<typeof chromium.launch>>|undefined;
try{
 browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE??"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true});
 const page=await browser.newPage({viewport:{width:1920,height:1032},locale:"zh-CN"});
 page.setDefaultTimeout(12000);page.on("pageerror",e=>errors.push(e.message));
 await page.route("**/*",r=>{const u=new URL(r.request().url());return ["localhost","127.0.0.1"].includes(u.hostname)||["data:","blob:"].includes(u.protocol)?r.continue():r.abort();});
 const session=await(await fetch(base+"/api/analysis/session")).json();assert.deepEqual(session.residentStorageTargets,profiles);
 await page.goto(base+"/solver/real?new=1");await page.locator(".product-language-select").selectOption("zh-CN");
 await page.getByLabel("根底池 bb",{exact:true}).fill("5");await page.getByLabel("有效后手 bb",{exact:true}).fill("100");await page.getByLabel("公共牌",{exact:true}).fill("5h Jc 7c");
 for(const [seat,hand] of [["OOP","AcAd:100"],["IP","KhKd:100"]]){
   await page.locator(".study-range-switch button").filter({hasText:seat}).click();const raw=page.locator(".study-range-raw:visible");
   if(!(await raw.locator("textarea").isVisible()))await raw.locator("summary").click();await raw.locator("textarea").fill(hand);
 }
 await page.getByRole("tab",{name:"计算",exact:true}).click();await page.getByRole("button",{name:"GPU",exact:true}).click();
 await page.getByLabel("GPU 显存上限",{exact:true}).fill("8000");
 const mode=page.getByLabel("GPU 保存方式",{exact:true}),boxes=page.locator(".run-gpu input[type=checkbox]"),card=page.locator("[data-preflight-result]"),run=page.locator(".gpu-actions button.cc-primary");
 const trace=()=>JSON.parse(readFileSync(join(data,"resident-flop-v1/last-gpu-preflight.json"),"utf8"));
 let expected:string|undefined;
 let lastRequest:unknown;
 async function quote(scenario:string,locale="zh-CN"){
   writeFileSync(scenarioFile,JSON.stringify({scenario}));
   const response=page.waitForResponse(r=>r.url().endsWith("/api/analysis/resident-flop")&&r.request().postDataJSON()?.op==="plan");
   await page.getByRole("button",{name:locale==="en"?"Check resources":"预检资源",exact:true}).click();
   const r=await response;const body=await r.json();const request=r.request().postDataJSON();lastRequest=request;
   const proof=trace();await card.waitFor();
   records.push({scenario,mode:request.targetIntent?.profile??(request.directFull?"legacyfull":"rlp"),status:r.status(),vram:body.vram,code:body.code,trace:{state:proof.state,failure:proof.failure,probes:proof.probes}});
   if(scenario==="both"){assert.equal(r.status(),200);assert.equal(body.supported,false);assert.equal(proof.state,"resource-rejected");assert.equal(proof.probes[0].classification,"CUDA_OVER_BUDGET");
     const signature=JSON.stringify(body.vram);if(expected)assert.equal(signature,expected);else expected=signature;
     assert.deepEqual(body.vram,{userCapBytes:8000*1048576,cudaFreeBytes:6628*1048576,nvmlFreeBytes:6500*1048576,reserveBytes:512*1048576,estimatedGpuBufferBytes:10616*1048576,runtimeMarginBytes:384*1048576,requiredBytes:11000*1048576,effectiveAvailableBytes:5988*1048576});
     assert.equal(await card.getAttribute("data-preflight-result"),"blocked");
     assert.equal(await card.locator("[data-vram-metric=required] b").innerText(),"10.74 GiB");
     assert.equal(await card.locator("[data-vram-metric=available] b").innerText(),"5.85 GiB");
     assert.equal(await card.locator("[data-vram-metric=deficit] b").innerText(),"4.89 GiB");
   }
   if(scenario!=="pass")assert.equal(await run.isDisabled(),true);
   return {body,status:r.status(),request,proof};
 }
 for(const m of ["rlp","full","standard","compact"]){await mode.selectOption(m);if(m!=="rlp"){assert.equal(await boxes.count(),3);assert.deepEqual(await boxes.evaluateAll(xs=>xs.map(x=>(x as HTMLInputElement).checked)),[false,false,false]);}
   await quote("both");}
 // Authentic API fail-closed independently of button disablement. The only
 // worker child is the fixture, and its first statement forbids training.
 const blocked=await fetch(base+"/api/analysis/resident-flop",{method:"POST",headers:{"content-type":"application/json","x-riverline-session":session.token},body:JSON.stringify({...lastRequest as object,op:"solve"})});
 assert(!blocked.ok);assert.equal((await blocked.json()).code,"CUDA_OVER_BUDGET");
 assert.equal(trace().probes[0].classification,"CUDA_OVER_BUDGET");
 // Legacy Full path must show the same validated measurement.
 await mode.selectOption("full");await boxes.first().check();await quote("both");
 await mode.selectOption("compact");
 for(const [s,zh] of [["cap","设定的显存上限不足","Configured VRAM cap is too low"],["free","设备当前可用显存不足","Insufficient free device memory"]]){
   await quote(s);await card.getByText(zh,{exact:true}).waitFor();
 }
 for(const [s,code,zh] of [["timeout","CUDA_PREFLIGHT_TIMEOUT","超过时间上限","time limit"],["device","CUDA_PREFLIGHT_DEVICE_ERROR","设备或驱动","device or driver"],["invalid","CUDA_PREFLIGHT_REJECTED","一致性校验","consistency"],["unknown","CUDA_PREFLIGHT_WORKER_REJECTED","不代表显存不足","does not necessarily indicate insufficient VRAM"]]){
   const r=await quote(s);assert.equal(r.body.code,code);assert.equal(r.proof.failure,code);
   assert.equal(await card.getAttribute("data-preflight-result"),"unknown");assert((await card.innerText()).includes(zh));
   assert.equal(await card.locator("[data-vram-metric]").count(),0);
 }
 for(const locale of ["zh-CN","en"]){
   await page.locator(".product-language-select").selectOption(locale);
   await page.setViewportSize(locale==="en"?{width:800,height:900}:{width:1920,height:1032});
   await quote("both",locale);
   const geometry=await boxes.evaluateAll(xs=>xs.map(x=>{const a=x.getBoundingClientRect(),b=x.nextElementSibling!.getBoundingClientRect();return {w:a.width,h:a.height,gap:b.left-a.right,overflow:x.closest("fieldset")!.scrollWidth>x.closest("fieldset")!.clientWidth+1};}));
   assert(geometry.every(x=>x.w===16&&x.h===16&&x.gap>=0&&x.gap<15&&!x.overflow));
   const details=card.locator("details");assert.equal(await details.count(),1);const box=await details.boundingBox();assert(box&&box.height<=36,JSON.stringify(box));
   await card.scrollIntoViewIfNeeded();await page.screenshot({path:join(out,locale+"-integrated-oom.png")});records.push({locale,geometry,collapsedHeight:box.height});
   if(locale==="en"){for(const [s,text] of [["timeout","timed out"],["device","device or driver"],["invalid","did not match its request"],["unknown","does not necessarily indicate insufficient VRAM"]]){await quote(s,locale);assert((await card.innerText()).includes(text),await card.innerText());}}
 }
 await boxes.nth(1).check();await boxes.nth(2).check();const success=await quote("pass","en");assert.equal(success.body.supported,true);assert.equal(await run.isEnabled(),true);assert.deepEqual(success.request.targetIntent,{profile:"s3-valued-compact/1",audit:"independent-full",qualityAudit:true});
 const invocations=readFileSync(workerLog,"utf8").trim().split(/\r?\n/).map(l=>JSON.parse(l));assert(invocations.every(x=>x.command==="preflight"));
 assert.deepEqual(errors,[]);
 writeFileSync(join(out,"integrated-receipt.json"),JSON.stringify({status:"PASS",scope:"actual compact Product browser route, authenticated actual server/adapter/residentApi, synthetic worker child replies, no CUDA/solve",records,invocations,errors},null,2));
 console.log("PASS: actual Product HTTP route and pinned fixture worker; storage parity, fail-closed direct solve, bilingual errors, no training.");
}finally{await browser?.close();rt.server.closeAllConnections();await new Promise<void>(r=>rt.server.close(()=>r()));}
