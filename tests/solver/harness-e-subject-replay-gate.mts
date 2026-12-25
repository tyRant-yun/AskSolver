/** Fixed independent oracle with actual authenticated runtime/reader and rendered UI.
 * All provider replies are synthetic, no user profile/credentials/solve. */
import assert from "node:assert/strict";
import {createServer,type ServerResponse} from "node:http";
import {once} from "node:events";
import {createHash,randomUUID} from "node:crypto";
import {readFileSync,writeFileSync,mkdirSync,existsSync} from "node:fs";
import {resolve,join} from "node:path";
import {execFileSync} from "node:child_process";
import {chromium} from "playwright";
import {startRuntime} from "../../runtime/server.ts";
import {turnAttempt} from "../../contracts/research-harness.ts";
import {coachEvidenceEvent} from "../../contracts/research-coach.ts";
import type {RangeContrastResult} from "../../contracts/research-matrix.ts";
const [stage,fixture,out]=process.argv.slice(2).map(p=>resolve(p));
assert(stage&&fixture&&out);assert(!existsSync(out));mkdirSync(out,{recursive:true});
const read=(p:string)=>JSON.parse(readFileSync(p,"utf8"));
const sha=(p:string)=>createHash("sha256").update(readFileSync(p)).digest("hex");
const root=resolve("tests/fixtures/coach/harness-phase0"),gold=read(join(root,"range-golden.json")),input=read(join(root,"range-input.json")),hold=read(join(root,"holdout-zh.json"));
const ix=read(join(fixture,"index.json"));for(const r of ix.files)assert.equal(sha(join(fixture,r.name)),r.sha256);
const sourceCommit=execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim();
const build=read("dist/build.json");assert.equal(build.productCommit,sourceCommit);assert.equal(build.dirty,false);
const id=read(join(fixture,"policy-receipt.json")).manifestSha256,path=ix.path,focus={studyId:id,path,seat:0,panel:"strategy"};
assert.deepEqual(path,input.identity.path);
const H=(i:string)=>hold.cases.find((x:any)=>x.id===i).prompt;
const H01=H("H01"),H03=H("H03");
const frac=(s:string)=>{const [n,d=1]=s.split("/").map(Number);return n/d};
const near=(actual:number,expected:number,label:string,tol=1e-6)=>assert.ok(Number.isFinite(actual)&&Math.abs(actual-expected)<=tol,label+": "+actual+" != "+expected);
const metric=(m:any,expected:string,label:string)=>{assert.equal(m.state,"ready",label);near(m.value,frac(expected),label);};
const labels=["frontdoor-current-direct","backdoor-current-direct"];
const narrow=["theory_lookup","theory_search","capabilities_get","study_list","node_inspect","node_locate","view_current","view_show","chance_report","combo_contributions","combo_inspect","range_report","range_lineage","range_analyze","range_contrast","node_compare"];
const omitted=["range_preview","solve_preview","constraint_preview","job_get","job_list","job_cancel"];
const report:any={pass:false,sourceCommit,build,fixtureSha:sha(join(fixture,"controlled-policy.rls")),stagePin:sha(join(stage,"compact/manifest.json")),oracleSha:sha(join(root,"range-golden.json")),cases:[],provider:"synthetic-loopback",nonlocalAttempts:0,redirectedFakeProvider:0};
const originalFetch=globalThis.fetch.bind(globalThis);
let providerEndpoint="";
globalThis.fetch=(i:any,init:any)=>{
 const u=new URL(typeof i==="string"?i:i instanceof URL?i.href:i.url);
 if((u.href==="https://api.deepseek.com/chat/completions"||u.href==="https://api.openai.com/v1/chat/completions")&&providerEndpoint){
  // Explicit public fake credentials only, never forward to the real host.
  const h=new Headers(init?.headers);assert.match(h.get("authorization")??"",/^Bearer E_NO_REAL_KEY$/);
  report.redirectedFakeProvider++;return originalFetch(providerEndpoint,init);
 }
 if(!["127.0.0.1","localhost"].includes(u.hostname)){report.nonlocalAttempts++;throw Error("nonlocal forbidden");}
 return originalFetch(i,init);
};
const readUser=(body:any)=>{return body.messages.map((m:any)=>{if(m.role!=="user")return null;try{return JSON.parse(m.content)}catch{return null}}).findLast((m:any)=>m?.question&&m?.evidence)};
const replies=(b:any)=>Object.fromEntries(b.messages.filter((m:any)=>m.role==="tool").map((m:any)=>[m.tool_call_id,JSON.parse(m.content)]));
const schemas=(b:any)=>b.tools?.map((t:any)=>t.function.name)??[];
const call=(i:string,name:string,input:unknown)=>({id:i,type:"function",function:{name,arguments:JSON.stringify(input)}});
const readWhole=(i:string)=>call(i,"range_report",{studyId:id,path,seat:0});
// Independently decode the documented model-facing column projection. Never call
// production projection/aggregation code to manufacture evaluator expectations.
function groupColumns(data:any){
 if(!data.modelProjection)return [data.left,data.right];
 const m=data.modelProjection;assert.equal(m.format,"range-evidence-columns/1");assert.equal(m.complete,true);
 assert.deepEqual(m.actionOrder,input.identity.actions);
 assert.deepEqual(m.metricTuple,["state","value","errorCodeIfError"]);
 assert.deepEqual(m.actionColumns,["conditionalFrequency","observedRangeContribution","fixedActionEvBb","selectionConditionedEvBb","selectedJointMass"]);
 const readMetric=(a:any)=>{assert(Array.isArray(a)&&a.length>=2);return {state:a[0],value:a[1]};};
 return [data.left,data.right].map(g=>({...g,share:readMetric(g.share),actions:g.actionRows.map((r:any,i:number)=>({action:m.actionOrder[i],conditionalFrequency:readMetric(r[0]),observedRangeContribution:readMetric(r[1]),fixedActionEvBb:readMetric(r[2]),selectionConditionedEvBb:readMetric(r[3]),selectedJointMass:r[4]}))}));
}
const groupValue=(data:any)=>{
 assert.equal(data.proof.identity.studyId,id);assert.deepEqual(data.proof.identity.path,path);assert.deepEqual(data.proof.identity.board,input.board);
 assert.deepEqual(data.proof.identity.actions,input.identity.actions);assert.equal(data.proof.identity.seat,0);assert.equal(data.proof.identity.actor,0);
 assert.equal(data.proof.projection,"incomplete");assert.equal(data.proof.identity.valueAvailability,"deferred");
 assert.equal(data.relation,"same-node-descriptive-not-causal");
 const groups=groupColumns(data);
 const values=groups.map((g:any,i:number)=>{
  const ex=gold.full[labels[i]],cov=gold.legalCoverage[labels[i]];
  for(const k of Object.keys(cov))assert.equal(g.coverage[k],cov[k],labels[i]+" "+k);
  near(g.coverage.jointMass,frac(ex.mass),"group joint mass");near(g.coverage.observedRangeJointMass,frac(gold.wholeRangeMass),"whole joint mass");
  assert.equal(g.coverage.completeness,"incomplete");metric(g.share,ex.share,labels[i]+" share");
  assert.deepEqual(g.actions.map((a:any)=>a.action),input.identity.actions);
  g.actions.forEach((a:any,j:number)=>{
   metric(a.conditionalFrequency,ex.frequencies[j],labels[i]+" conditional");
   metric(a.observedRangeContribution,ex.wholeRangeBranchContribution[j],labels[i]+" whole contribution");
   assert.equal(a.fixedActionEvBb.state,"deferred");
  });
  const filter=g.filter.allOf;assert.ok(filter.some((s:any)=>s.street==="flop-origin"&&s.draw===(i?"backdoor":"direct")&&s.suit===(i?"h":"s")));
  assert.ok(filter.some((s:any)=>s.street==="current"&&s.draw==="direct"&&s.suit===(i?"h":"s")));
  return g.actions.find((a:any)=>a.action==="bet-to:1500").observedRangeContribution.value;
 });
 const expected=labels.reduce((s,k)=>s+frac(gold.full[k].wholeRangeBranchContribution[2]),0);
 near(values[0]+values[1],expected,"whole node contribution");
 assert.notEqual(values[0]+values[1],frac(gold.wholeRange.wholeRangeBranchContribution[2]),"other group also contributes");
 return {values,combined:values[0]+values[1],proof:data.proof};
};
let mode="stop",bodies:any[]=[],providerError:unknown;
function reset(m:string){mode=m;bodies=[];providerError=undefined;}
const format=(x:number)=>Number((x*100).toFixed(4));
const publicText=(u:any)=>{
 if(!u?.prefetchedGroupEvidence?.ok)return "只有现有证据；分组资料未核实，不应断言数值。";
 // Fake model uses its actual supplied evidence, not the evaluator golden.
 const a=u.prefetchedGroupEvidence.data;const v=groupColumns(a).map(g=>{const row=g.actions.find((x:Pick<RangeContrastResult["left"]["actions"][number],"action"|"observedRangeContribution">)=>x.action==="bet-to:1500");assert.equal(row.observedRangeContribution.state,"ready");return row.observedRangeContribution.value;});
 return "观察范围的节点大注频率贡献："+format(v[0])+"% + "+format(v[1])+"% = "+format(v[0]+v[1])+"%。分母是节点已观察联合权重；不是大盲金额，也不是完整合法范围。";
};
const send=(r:ServerResponse,obj:unknown,status=200)=>{r.writeHead(status,{"Content-Type":"application/json"});r.end(JSON.stringify(obj))};
const provider=createServer(async(req,res)=>{
 try{
  let raw="";for await(const c of req)raw+=c.toString();const b=JSON.parse(raw);bodies.push(b);const n=bodies.length,u=readUser(b);
  const reply=(finish_reason:string,content:any,calls?:any[])=>send(res,{choices:[{finish_reason,message:{content,...(calls?{tool_calls:calls}:{}),...(b.model==="deepseek-v4-pro"?{reasoning_content:"E synthetic protocol only"}:{})}}],usage:{prompt_tokens:20,completion_tokens:10}});
  if(mode==="length-length"||mode==="length-stop"&&n===1){reply("length","");return;}
  if(mode==="rate-limit"){send(res,{error:"scripted local busy"},429);return;}
  if(mode==="missing"&&n===1){reply("tool_calls",null,[readWhole("whole-not-group")]);return;}
  if(mode==="scope"&&n===1){reply("tool_calls",null,[[0,false],[1,false],[0,true]].map(([seat,includeValues],j)=>call("scope-"+j,"range_analyze",{studyId:id,path,seat,includeValues,groups:[{id:"whole",filter:{allOf:[]}}]})));return;}
  if(mode==="off-seat"&&n===1){reply("tool_calls",null,[call("wrong-seat","range_analyze",{studyId:id,path,seat:1,includeValues:false,groups:[{id:"whole",filter:{allOf:[]}}]})]);return;}
  if(mode==="catalog"&&n===1){reply("tool_calls",null,[call("discover","capabilities_get",{}),call("unadvertised-read","job_list",{}),call("unadvertised-cancel","job_cancel",{jobId:randomUUID()}),call("unauthorized-write","solve_submit",{}),call("known-read","view_current",{})]);return;}
  if(mode==="catalog"&&n===2){reply("tool_calls",null,[call("advertised-read","job_list",{})]);return;}
  reply("stop",publicText(u));
 }catch(e){providerError=e;send(res,{error:"local fixture error"},500);}
});
provider.listen(0,"127.0.0.1");await once(provider,"listening");providerEndpoint="http://127.0.0.1:"+(provider.address() as {port:number}).port+"/chat/completions";
const compatible={provider:"compatible",model:"e-independent-loopback",key:"",endpoint:providerEndpoint,researchBudget:"standard"};
const ds={provider:"deepseek",model:"deepseek-v4-pro",key:"E_NO_REAL_KEY",reasoning:"high",researchBudget:"standard"};
const openai={provider:"openai",model:"gpt-4o",key:"E_NO_REAL_KEY",researchBudget:"standard"};
let runtime:any,browser:any,page:any;
const ev=(raw:string)=>raw.trim().split("\n").filter(Boolean).map(l=>JSON.parse(l));
const attempt=(events:any[])=>turnAttempt.parse(events.filter(e=>e.type==="attempt").at(-1)?.attempt);
const evidence=(events:any[],a:any)=>{
 const g=events.filter(e=>e.type==="coach-evidence").map(e=>coachEvidenceEvent.parse(e)).find(e=>e.ref.operation==="range.contrast");assert(g,"real group proof");
 assert.equal(g.turn,a.turn);assert.ok(a.coverage.verified.includes(g.ref.receiptSha256));assert.ok(a.evidence.some((e:any)=>e.receiptSha256===g.ref.receiptSha256&&e.querySha256===g.ref.querySha256));
 return {...groupValue(g.data),receipt:g.ref.receiptSha256,query:g.ref.querySha256};
};
const checkWire=(b:any)=>(()=>{const u=readUser(b);assert(u?.prefetchedGroupEvidence?.ok);return {u,g:groupValue(u.prefetchedGroupEvidence.data)}})();
let base="",headers:any;
async function ask(conversation:string,question:string,history:any[]=[],config:any=compatible,where=focus,parent?:string){
 const q={turn:randomUUID(),config,focus:where,question,history};
 const response=await fetch(base+"/api/research/agent",{method:"POST",headers,body:JSON.stringify(parent?{action:"continue-turn",conversation,parentAttempt:parent,request:q}:{action:"start-turn",conversation,request:q})});
 const events=ev(await response.text());if(providerError)throw providerError;
 const a=attempt(events),done=events.find(x=>x.type==="done");assert.equal(a.conversation,conversation);assert.equal(a.turn,q.turn);assert.deepEqual(a.sideEffectIds,[]);assert.equal(a.budget?.providerRequests,bodies.length);
 return {a,events,done,history:done?{question,answer:done.result.answer,context:done.result.context}:null};
}
const sel=new Set((process.env.ASKSOLVER_E_SUBJECT_CASES??"").split(",").filter(Boolean));
async function step(name:string,fn:()=>Promise<any>){
 if(sel.size&&!sel.has(name))return;
 const began=performance.now();try{const data=await fn();report.cases.push({name,pass:true,ms:performance.now()-began,...data});}
 catch(e){report.cases.push({name,pass:false,ms:performance.now()-began,error:String(e)});if(page)await page.screenshot({path:join(out,"failure-"+name+".png")}).catch(()=>{});}
}
try{
 process.env.ASKSOLVER_RESEARCH_FILE=join(out,"research-access.json");delete process.env.ASKSOLVER_AGENT_DEV_TRACE;delete process.env.RIVERLINE_RESEARCH_FILE;
 runtime=startRuntime({directory:join(out,"profile"),compact:{root:stage,pin:report.stagePin,adapter:sha(join(stage,"compact-entry.py"))},policyHost:{python:join(stage,"compact/python/python.exe"),evaluationRoot:join(stage,"study-runtime"),compact:true},port:0,serve:true,frontendDirectory:resolve("dist"),desktopUiCulture:"zh-CN"});
 if(!runtime.server.listening)await once(runtime.server,"listening");base="http://127.0.0.1:"+runtime.server.address().port;
 const token=(await(await fetch(base+"/api/analysis/session")).json()).token;headers={"x-riverline-session":token,"Content-Type":"application/json",Origin:base};
 const imp=await fetch(base+"/api/compact/import?"+new URLSearchParams({digest:id,name:"controlled-policy.rls"}),{method:"POST",headers:{"x-riverline-session":token},body:readFileSync(join(fixture,"controlled-policy.rls"))});assert.ok(imp.ok,await imp.text());
 await step("H01-H03-F21",async()=>{
  const c=randomUUID();reset("length-length");const first=await ask(c,H01);
  assert.equal(first.a.state,"partial");assert.equal(first.a.failure,"provider-length");assert.equal(first.a.recovery,"explicit-continue");assert.equal(bodies.length,2);assert.equal(bodies[1].tools,undefined);
  const g1=evidence(first.events,first.a);assert(first.history);
  for(const b of bodies){const {u,g}=checkWire(b);assert.equal(u.researchIntent.family,"flush-draw-origin");assert.equal(g.proof.querySha256,g1.query);}
  assert.deepEqual([...schemas(bodies[0])].sort(),[...narrow,...omitted].sort());
  reset("length-stop");const next=await ask(c,H03,[first.history!]);const g2=evidence(next.events,next.a);
  assert.equal(bodies.length,2);assert.equal(bodies[1].tools,undefined);
  for(const b of bodies){const {u,g}=checkWire(b);assert.equal(u.researchIntent.source,"prior-user");assert.equal(u.researchIntent.antecedentUserQuestion,H01);assert.equal(u.researchIntent.metric.kind,"group-frequency-contribution");assert.equal(u.researchIntent.metric.denominator,"current-node-seat-compatible-joint-mass");assert.equal(u.researchIntent.metric.unit,"percentage-points");assert.deepEqual(u.researchIntent.metric.actions,["bet-to:1500"]);assert.equal(g.proof.querySha256,g2.query);}
  assert.deepEqual(readUser(bodies[1]).priorUserQuestions,[{question:H01}]);
  assert.equal(next.a.state,"partial");assert.equal(next.a.recovery,"none");assert.ok(next.a.coverage.missing.includes("RANGE_EVIDENCE_INCOMPLETE"));assert.ok(!next.a.coverage.missing.includes("GROUP_EVIDENCE_UNAVAILABLE"));
  assert(next.done?.result?.answer?.includes(String(format(g2.combined))));
  return {first:first.a,next:next.a,group:g2,visibleSyntheticAnswer:next.done.result.answer,initialAndSynthesisVerified:true};
 });
 await step("F14-missing-group",async()=>{
  reset("missing");const r=await ask(randomUUID(),"对比这个节点的顶对和顺子听牌两组手牌，为什么他们下注频率不同？");
  assert.notEqual(r.a.state,"complete");assert.ok(r.a.coverage.missing.includes("GROUP_EVIDENCE_UNAVAILABLE"));assert.ok(!r.a.evidence.some(e=>["range.contrast","range.analyze"].includes(e.operation)));
  assert(!readUser(bodies[0])?.prefetchedGroupEvidence?.ok);return {attempt:r.a,requests:bodies.length};
 });
 await step("F17-scope",async()=>{
  reset("scope");const r=await ask(randomUUID(),"对比当前节点翻牌前门花和转牌形成后门花两类范围，同时查看双方范围和对手策略，必要时计算我的行动 EV。");
  const g=evidence(r.events,r.a),got=Object.values(replies(bodies.at(-1))).filter((q:any)=>q?.data?.proof);
  assert.equal(r.a.state,"partial");assert.equal(got.length,3);assert.ok(got.every((q:any)=>q.ok));
  const ids=got.map((q:any)=>q.data.proof.identity);assert.deepEqual(ids.map(x=>x.seat),[0,1,0]);assert.deepEqual(ids.map(x=>x.valueAvailability),["deferred","deferred","fixed-policy-ready"]);assert(ids[2].evaluatorSha256);
  assert.ok(got.every((q:any)=>q.data.proof.cache!=="verified-reuse"));return {group:g,requestCount:bodies.length,identities:ids,attempt:r.a};
 });
 await step("F17-offseat",async()=>{
  reset("off-seat");const r=await ask(randomUUID(),"这个节点我这手的行动频率是多少？");
  const vals=Object.values(replies(bodies.at(-1))) as any[];
  assert(vals.length&&vals.every(q=>!q.ok));assert(!r.a.evidence.some(e=>e.identity.seat===1));return {attempt:r.a,rejection:vals.map(q=>q.code)};
 });
 await step("F22-recovery",async()=>{
  const c=randomUUID();reset("rate-limit");const first=await ask(c,H01);
  assert.equal(first.a.failure,"provider-rate-limit");assert.equal(first.a.recovery,"explicit-continue");assert.equal(bodies.length,1);evidence(first.events,first.a);
  reset("stop");const next=await ask(c,H01,[],compatible,focus,first.a.attempt);
  assert.equal(next.a.parentAttempt,first.a.attempt);assert.equal(next.a.state,"partial");assert.equal(next.a.recovery,"none");assert.equal(bodies.length,1);evidence(next.events,next.a);
  return {first:first.a,next:next.a};
 });
 await step("C-advertisement",async()=>{
  reset("catalog");const r=await ask(randomUUID(),H01,[],ds);
  assert.equal(bodies.length,3);assert.deepEqual([...schemas(bodies[0])].sort(),[...narrow].sort());
  assert.deepEqual([...schemas(bodies[1])].sort(),[...narrow,...omitted].sort());assert.deepEqual([...schemas(bodies[2])].sort(),[...narrow,...omitted].sort());
  const q=replies(bodies[1]);assert(q.discover.ok&&q["known-read"].ok);
  for(const k of ["unadvertised-read","unadvertised-cancel"]){assert.equal(q[k].ok,false);assert.equal(q[k].code,"TOOL_CATALOG_EXPANDED");}
  assert.equal(q["unauthorized-write"].ok,false);assert.equal(q["unauthorized-write"].code,"INFORMATION_RESTRICTED");
  const next=replies(bodies[2]);assert.equal(next["advertised-read"].ok,true);assert(!r.events.some(e=>e.type==="approval"));
  assert(!r.a.coverage.missing.includes("TOOL_CATALOG_EXPANDED"));assert(!r.a.evidence.some(e=>e.identity.seat!==0));evidence(r.events,r.a);
  const first=schemas(bodies[0]),expanded=schemas(bodies[1]),sizes=bodies.map(b=>Buffer.byteLength(JSON.stringify(b)));
  reset("stop");const nonDs=await ask(randomUUID(),H01,[],openai);assert.equal(bodies.length,1);assert.deepEqual([...schemas(bodies[0])].sort(),[...narrow,...omitted].sort());assert(!readUser(bodies[0]).toolCatalog);evidence(nonDs.events,nonDs.a);
  return {first,expanded,wireBytes:sizes,actualRead:next["advertised-read"].ok,nonDsFull:true};
 });
 await step("UI-contribution",async()=>{
  const loc=await(await fetch(base+"/api/research/agent",{method:"POST",headers,body:JSON.stringify({action:"locate",target:focus})})).json();assert(loc.ok);const uiPath=loc.data.initialPath;
  browser=await chromium.launch({channel:"msedge",headless:true});page=await browser.newPage({viewport:{width:1920,height:1032}});page.setDefaultTimeout(25000);const errors:string[]=[];page.on("pageerror",(e:any)=>errors.push(e.message));
  await page.route("**/*",(route:any)=>{const u=new URL(route.request().url());return ["127.0.0.1","localhost"].includes(u.hostname)||["data:","blob:"].includes(u.protocol)?route.continue():route.abort()});
  await page.addInitScript(()=>{const f=window.fetch.bind(window);(window as any).__e=[];window.fetch=async(...args)=>{const r=await f(...args);if(r.url.endsWith("/api/research/agent")&&r.headers.get("content-type")?.includes("ndjson"))void r.clone().text().then(t=>(window as any).__e.push(t));return r;}});
  await page.goto(base+"/solver/real?offlineProfile=solutions&offlineStudy=study-"+id+"&offlinePath="+uiPath);
  await page.locator(".hu-research-workbench").waitFor({timeout:45000});
  if(!await page.locator("#rl-research-assistant[data-open=true]").count())await page.locator("button.rl-tutor-launch").click();
  await page.getByRole("button",{name:"模型设置",exact:true}).click();await page.locator(".rl-profile-fields select").first().selectOption("compatible");
  await page.locator('.rl-profile-fields input[maxlength="128"]').fill("e-independent-loopback");
  await page.locator('input[type="url"]').fill(providerEndpoint);await page.getByRole("button",{name:"返回问答",exact:true}).click();
  const rows=page.locator(".rl-tutor-turn");
  const uiAsk=async(q:string)=>{const n=await page.evaluate(()=>(window as any).__e.length);await page.locator("#rl-research-assistant textarea").last().fill(q);await page.locator(".rl-send .rl-tutor-primary").click();await page.waitForFunction((n:number)=>(window as any).__e.length>n,n,{timeout:60000});return ev(await page.evaluate((n:number)=>(window as any).__e[n],n));};
  reset("length-length");const e1=await uiAsk(H01),a1=attempt(e1);evidence(e1,a1);assert.equal(a1.recovery,"explicit-continue");
  reset("length-stop");const e2=await uiAsk(H03),a2=attempt(e2),group=evidence(e2,a2);assert.equal(a1.conversation,a2.conversation);assert.equal(a2.recovery,"none");
  const card=rows.last().locator("[data-coach-evidence]").last();await card.waitFor();await card.getByRole("button",{name:"定位来源并展开对照"}).click();
  await card.and(page.locator("[data-source-rendered=true]")).waitFor();
  const cells=card.locator('[data-action="bet-to:1500"] [data-node-contribution]');assert.equal(await cells.count(),2);
  const unit=page.locator("select.hu-probability-unit:visible"),pcts=await cells.allTextContents();
  for(let i=0;i<2;i++){assert(pcts[i].endsWith("%"));near(parseFloat(pcts[i]),group.values[i]*100,"visible percent",0.006);}
  await card.scrollIntoViewIfNeeded();await page.screenshot({path:join(out,"H03-visible-percent-1920.png")});
  // Real control, never mutate browser storage or force click. It is in the workbench toolbar.
  await unit.selectOption("‰");await page.waitForFunction(()=>[...document.querySelectorAll('[data-source-rendered=true] [data-action="bet-to:1500"] [data-node-contribution]')].some(e=>e.textContent?.endsWith("‰")));
  const pm=await cells.allTextContents();for(let i=0;i<2;i++){assert(pm[i].endsWith("‰"));near(parseFloat(pm[i]),group.values[i]*1000,"visible permille",0.06);}
  await card.scrollIntoViewIfNeeded();await page.screenshot({path:join(out,"H03-visible-permille-1920.png")});
  await page.locator(".product-language-select").selectOption("en");await page.setViewportSize({width:1366,height:768});await card.getByText("Verified range evidence",{exact:true}).waitFor();
  await card.scrollIntoViewIfNeeded();assert.match(await card.innerText(),/Node contribution|legal rows absent/);await page.screenshot({path:join(out,"H03-visible-permille-en-1366.png")});
  assert.equal(errors.length,0);await browser.close();browser=undefined;page=undefined;
  return {conversation:a2.conversation,group,pcts,pm,screenshots:["H03-visible-percent-1920.png","H03-visible-permille-1920.png","H03-visible-permille-en-1366.png"]};
 });
 report.pass=report.cases.length>0&&report.cases.every((c:{name:string;pass:boolean;ms:number})=>c.pass)&&!report.nonlocalAttempts;
}finally{
 if(browser)await browser.close();
 if(runtime)await runtime.close();
 provider.closeAllConnections();await new Promise<void>(r=>provider.close(()=>r()));globalThis.fetch=originalFetch;
 writeFileSync(join(out,"acceptance.json"),JSON.stringify(report,null,2)+"\n");
}
assert(report.pass,"Independent targeted gate failed; inspect receipt");
