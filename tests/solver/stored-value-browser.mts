/** Real Product archive UI. Fixed public synthetic archive, actual reader; a
 * test-only delayed request proves metric work cannot block strategy paint. */
import assert from "node:assert/strict";
import {readFileSync,mkdirSync,writeFileSync} from "node:fs";
import {join,resolve} from "node:path";
import {once} from "node:events";
import {chromium,type Browser} from "playwright";
import {startRuntime} from "../../runtime/server.ts";
import {StudyReader} from "../../runtime/engines/offline-study-reader.ts";
const output=resolve(process.argv[2]);mkdirSync(output,{recursive:true});
const fixtures=process.env.VALUED_QA_PROFILES!,host={python:process.env.VALUED_QA_PYTHON!,
 evaluationRoot:process.env.VALUED_QA_CORE!,compact:true as const};
const archive=join(fixtures,"new","compact.rls");
const receipt=JSON.parse(readFileSync(join(fixtures,"new","compact.json"),"utf8"));
const runtime=startRuntime({directory:join(output,"profile"),workspaceId:"stored-value-browser",port:0,serve:true,frontendDirectory:resolve("dist")});
const key=await runtime.service.real.offlineStudies.trial({archive,digest:receipt.manifestSha256,label:"Public fixed fixture"},host);
const address=runtime.server.address()??await once(runtime.server,"listening").then(()=>runtime.server.address());
assert.ok(address&&typeof address==="object");
const original=StudyReader.prototype.request;
let held:StudyReader|undefined,enter!:()=>void,release!:()=>void;
const started=new Promise<void>(r=>enter=r),delay=new Promise<void>(r=>release=r);
StudyReader.prototype.request=function(this:StudyReader,...args:Parameters<StudyReader["request"]>){
 if(!held&&args[1].op==="range"){
  held=this;enter();
  return delay.then(()=>original.apply(this,args));
 }
 return original.apply(this,args);
} as typeof original;
let browser:Browser|undefined;
try{
 browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
const page=await browser.newPage({viewport:{width:1366,height:768}});
const errors:string[]=[];const responses:{path:string|null,values:boolean,status:number}[]=[];
page.on("pageerror",e=>errors.push(e.message));
page.on("response",r=>{const u=new URL(r.url());if(u.pathname==="/api/analysis/offline-turn"&&u.searchParams.get("board")===key)
 responses.push({path:u.searchParams.get("path"),values:u.searchParams.has("values"),status:r.status()});});
await page.route("**/*",r=>{const u=new URL(r.request().url());return u.hostname==="127.0.0.1"||u.hostname==="localhost"||u.protocol==="data:"||u.protocol==="blob:"?r.continue():r.abort();});
 await page.goto(`http://127.0.0.1:${address.port}/solver/real?offlineProfile=solutions&offlineStudy=${key}&offlinePath=`);
 await Promise.race([started,new Promise((_,reject)=>setTimeout(()=>reject(Error("metric request never arrived")),10000))]);
 const matrix=page.locator('[data-matrix-role="strategy"]:visible').first();
 await matrix.waitFor();
 await page.locator('[data-stored-values="loading"]').waitFor();
 const before=await page.locator(".rl-node-readings").innerText();
 assert.ok(!/\d+\.\d+ bb/.test(before),before);
 assert.ok(await matrix.locator("button").count()>100);
 await page.screenshot({path:join(output,"01-strategy-while-values-held.png")});
 const arrow=page.locator(".rl-choices:visible .rl-choice").first().locator("button").last();
 assert.equal(await arrow.isEnabled(),true);await arrow.click();
 await page.waitForURL(u=>u.searchParams.get("offlinePath")==="0");
 await matrix.waitFor();
 assert.ok(held);
 await page.waitForFunction(()=>!!document.querySelector('[data-stored-values="loading"]'));
 // Previous request was cancelled and its worker closed without blocking the new strategy.
 await Promise.race([new Promise<void>(resolve=>{const poll=setInterval(()=>{if(!held?.available()){clearInterval(poll);resolve();}},20);poll.unref();}),new Promise((_,reject)=>setTimeout(()=>reject(Error("old metric worker not cancelled")),5000))]);
 assert.equal(held.available(),false);
 await page.screenshot({path:join(output,"02-next-node-strategy-before-values.png")});
 release();
 await page.waitForFunction(()=>!document.querySelector('[data-stored-values="loading"]'),{},{timeout:15000});
 const after=await page.locator(".rl-node-readings").innerText();
 assert.match(after,/\d+\.\d+ bb/);
 await page.screenshot({path:join(output,"03-next-node-archived-values-ready.png")});
 assert.equal(errors.length,0);
 assert.ok(responses.some(r=>r.path==="0"&&!r.values&&r.status===200));
 assert.ok(responses.some(r=>r.path==="0"&&r.values&&r.status===200));
 writeFileSync(join(output,"proof.json"),JSON.stringify({status:"pass",responses,errors,before,after,cancelledWorker:!held.available()},null,2));
 console.log("PASS: actual strategy matrix paints while archived values held; navigation cancels obsolete worker; new real EV/EQ paints.");
}finally{
 release();StudyReader.prototype.request=original;await browser?.close();await runtime.close();
}
