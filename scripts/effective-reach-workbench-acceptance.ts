import assert from "node:assert/strict";
import {mkdirSync,readFileSync,writeFileSync,existsSync} from "node:fs";
import {resolve,join} from "node:path";
import {createHash} from "node:crypto";
import {once} from "node:events";
import {chromium} from "playwright";
import {startRuntime} from "../runtime/server.ts";
const [stage,fixture,out]=process.argv.slice(2).map(x=>resolve(x));
mkdirSync(out,{recursive:true});
const hash=(p:string)=>createHash("sha256").update(readFileSync(p)).digest("hex");
const cfg={root:stage,pin:hash(join(stage,"compact","manifest.json")),adapter:hash(join(stage,"compact-entry.py"))};
const full=JSON.parse(readFileSync(join(fixture,"full-receipt.json"),"utf8")).manifestSha256;
const profile=join(out,"profile");assert(!existsSync(profile));
const runtime=startRuntime({compact:cfg,port:0,serve:true,directory:profile,frontendDirectory:resolve("dist")});
await once(runtime.server,"listening");
const address=runtime.server.address();assert(address&&typeof address==="object");
const base="http://127.0.0.1:"+address.port;
const token=(await(await fetch(base+"/api/analysis/session")).json()).token;
const route=base+"/solver/real?offlineProfile=solutions&offlineStudy=study-"+full+"&offlinePath=0";
const r=await fetch(base+"/api/compact/import?"+new URLSearchParams({digest:full,name:"Existing public fixture"}),{method:"POST",headers:{"x-riverline-session":token},body:readFileSync(join(fixture,"small-full.rls"))});assert(r.ok,await r.text());
const browser=await chromium.launch({channel:"chrome",headless:true});
const observations:any[]=[];
try {
 for(const locale of ["zh-CN","en"]){
  const c=await browser.newContext({viewport:{width:1366,height:850},locale});
  await c.addInitScript(l=>localStorage.setItem("asksolver.ui.locale.v1",l),locale);
  const p=await c.newPage(),errors:string[]=[];p.on("pageerror",e=>errors.push(e.message));
  await p.goto(route);
  await p.locator('[data-matrix-role="strategy"] button').first().waitFor();
  await p.locator('[data-probability-unit]').waitFor();
  await p.screenshot({path:join(out,"real-"+locale+"-percent.png")});
  const raw=await(await fetch(base+"/api/analysis/offline-turn?"+new URLSearchParams({profile:"solutions",board:"study-"+full,path:"0",player:"1"}))).json();
  if(locale==="zh-CN") writeFileSync(join(out,"public-fixture-shape.json"),JSON.stringify({keys:Object.keys(raw),actor:raw.actor,exampleRow:raw.rows?.[0],liveRow:raw.rows?.find((x:any)=>x.conditionalProbability>0),study:raw.study,menu:raw.menu},null,2));
  const unit=p.locator('[data-probability-unit]');assert.equal(await unit.inputValue(),"%");
  await unit.selectOption("\u2030");await p.screenshot({path:join(out,"real-"+locale+"-permille.png")});
  await p.reload();await p.locator('[data-probability-unit]').waitFor();assert.equal(await p.locator('[data-probability-unit]').inputValue(),"\u2030");
  const metric=p.locator(".hu-matrix-metric");
  let lineEvidence:any=null;
  if(await metric.locator('option[value="line-reach"]').count()){
   await metric.selectOption("line-reach");
   await p.locator('[data-matrix-metric="line-reach"] [data-combo-slot][data-line-reach]').first().waitFor();
   const cells=p.locator('[data-matrix-metric="line-reach"] [data-combo-slot][data-line-reach]');
   const rawBefore=await cells.evaluateAll(es=>es.map(e=>[(e as HTMLElement).dataset.lineReach,(e as HTMLElement).dataset.reachBand]));
   const legendPermille=await p.locator('[data-surface="combo-suit-legend"]').innerText();assert.match(legendPermille,/\u2030/);
   await p.screenshot({path:join(out,"real-line-"+locale+"-permille.png")});
   await p.locator('[data-probability-unit]').selectOption("%");
   const rawAfter=await cells.evaluateAll(es=>es.map(e=>[(e as HTMLElement).dataset.lineReach,(e as HTMLElement).dataset.reachBand]));
   assert.deepEqual(rawAfter,rawBefore);
   const legendPercent=await p.locator('[data-surface="combo-suit-legend"]').innerText();assert.match(legendPercent,/%/);assert.doesNotMatch(legendPercent,/\u2030/);
   await p.screenshot({path:join(out,"real-line-"+locale+"-percent.png")});
   lineEvidence={cells:rawBefore.length,legendPermille,legendPercent,paletteUnchanged:true};
   await metric.selectOption("strategy");await p.locator('[data-probability-unit]').selectOption("\u2030");
  }
  // Render test-only browser response overlay. The archived source and research APIs remain unchanged.
  const menuLength=raw.rows.find((x:any)=>Array.isArray(x.allocation))?.allocation.length;assert(menuLength>=2);
  await p.route("**/api/analysis/offline-turn?*",async req=>{
   const res=await req.fetch();const d=await res.json();
   if(d.kind!=="decision"||d.actor!==1){await req.fulfill({response:res});return;}
   const keys=["5c4c","5d4d","5h4h","5s4s","AcAd"];
   const shares=[1.901976e-8,1.901976e-8,2.056968e-6,.0155545673,1-2*1.901976e-8-2.056968e-6-.0155545673];
   const template=d.rows.find((x:any)=>x.availability==="available"&&Array.isArray(x.allocation));
   const allocation=Array(menuLength).fill(0);allocation[0]=.498;allocation[1]=.502;
   const actionEvBb=Array(menuLength).fill(-61.25);actionEvBb[0]=0;
   d.rows=keys.map((combo,i)=>({...template,combo,hand:i===4?"AA":"54s",conditionalProbability:shares[i],compatibleMass:shares[i],ownReachWeight:shares[i],allocation,actionEvBb,equity:i===3?.297:0,evBb:-30.7475,availability:"available",reason:null}));
   d.classes=[{hand:"54s",probability:shares.slice(0,4).reduce((a,b)=>a+b,0)},{hand:"AA",probability:shares[4]}];
   d.study.absoluteReach=3.040909775e-7;
   await req.fulfill({response:res,json:d});
  });
  await p.reload();
  await p.locator('[data-probability-unit]').waitFor();
  await p.locator('[data-matrix-role="strategy"] button').filter({hasText:"54s"}).click();
  await p.locator('article[data-effective-muted=true]').first().waitFor();
  assert.equal(await p.locator('article[data-effective-muted=true]').count(),2);
  assert.equal(await p.locator('article[data-effective-reach="low-reach"]').count(),1);
  const hidden=await p.locator('article[data-effective-muted=true]').first().innerText();
  assert.match(hidden,/\u2030/);assert.doesNotMatch(hidden,/EV -30|502\u2030/);
  await p.screenshot({path:join(out,"synthetic-"+locale+"-muted-permille.png")});
  await p.locator('[data-effective-toggle]').first().click();
  assert.equal(await p.locator('article[data-effective-muted=true]').count(),0);
  const revealed=await p.locator('article[data-effective-reach="effective-zero"]').first().innerText();
  const rawMix=await p.locator('article[data-effective-reach="effective-zero"] [role="img"]').first().getAttribute("aria-label");assert.match(rawMix??"",/502(?:\.0+)?\u2030/);
  await p.screenshot({path:join(out,"synthetic-"+locale+"-raw-permille.png")});
  await p.locator('[data-probability-unit]').selectOption("%");const percent=await p.locator('article[data-effective-reach="effective-zero"]').first().innerText();const percentMix=await p.locator('article[data-effective-reach="effective-zero"] [role="img"]').first().getAttribute("aria-label");assert.match(percentMix??"",/50\.2\d*%/);assert.doesNotMatch(percent,/\u2030/);
  await p.screenshot({path:join(out,"synthetic-"+locale+"-raw-percent.png")});
  const top=await p.locator(".rl-source-status").innerText();assert.match(top,/%/);
  const scrollWidth=await p.evaluate(()=>({width:innerWidth,doc:document.documentElement.scrollWidth}));
  assert.ok(scrollWidth.doc<=scrollWidth.width+1,JSON.stringify(scrollWidth));assert.deepEqual(errors,[]);
  observations.push({locale,hidden,revealed,rawMix,percent,percentMix,top,scrollWidth,errors,lineEvidence});
  await c.close();
 }
} finally {await browser.close();await runtime.close();writeFileSync(join(out,"acceptance.json"),JSON.stringify(observations,null,2));}
