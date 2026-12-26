// Test only with the public W1 CPU pair, a new package and its own dev-workspace.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync, readdirSync, statSync} from "node:fs";
import {request} from "node:http";
import {join} from "node:path";
import {setTimeout as wait} from "node:timers/promises";

const sha=b=>createHash("sha256").update(b).digest("hex");
const json=path=>JSON.parse(readFileSync(path,"utf8"));
const elapsed=start=>Math.round(performance.now()-start);
const library=dir=>join(dir,"dev-workspace/research/library");
const archives=dir=>readdirSync(library(dir)).filter(f=>f.endsWith(".rls")).map(f=>join(library(dir),f));
function fixture(samples,label){
  const [key,digest]=json(join(samples,"pins.json"))[label];
  const path=join(samples,label);
  const files=["policy.rls","policy.json"].map(name=>join(path,name));
  const data=readFileSync(files[0]),receipt=json(files[1]);
  assert.equal(sha(data),digest);
  assert.equal(receipt.manifestSha256,key);
  assert.equal(receipt.archiveBytes,data.length);
  return {data,files,receipt,key,digest,path};
}

export function intact(dir,samples){
  const files=archives(dir);
  assert.equal(files.length,1,"partial upload survived close");
  assert.equal(sha(readFileSync(files[0])),fixture(samples,"turn").digest);
}

// Leave the upload open while the dedicated browser exits. No invented receipt
// or synthetic failure flag: require actual bytes in a second unpublished file.
export async function partial(page,dir,samples){
  const {data,key}=fixture(samples,"flop");
  intact(dir,samples);
  const [original]=archives(dir);
  const auth=await page.evaluate(async()=>({
    host:sessionStorage.getItem("asksolver.host"),
    token:(await (await fetch("/api/analysis/session")).json()).token,
  }));
  const url=new URL(page.url());
  let ended=false;
  const upload=request(url.origin+"/api/compact/import?name=partial&digest="+key,{
    method:"POST",headers:{"Content-Length":data.length,Origin:url.origin,"X-Host-Session":auth.host,
    "X-Riverline-Session":auth.token,"Content-Type":"application/octet-stream"}
  },res=>{ended=true;res.resume()});
  upload.on("error",()=>{ended=true});
  const bytes=Math.floor(data.length/2);
  upload.write(data.subarray(0,bytes));
  const start=performance.now();
  while(!ended&&elapsed(start)<5000){
    const file=archives(dir).find(p=>p!==original);
    if(file&&statSync(file).size===bytes)return {bytes,total:data.length};
    await wait(25);
  }
  upload.destroy();
  throw Error("Did not observe partial import");
}

function checkRows(view,q,stage){
  const actual=[...view.rows,...view.blockedRows];
  assert.equal(actual.length,q.values.rows.length);
  assert.equal(view.study.gameId,q.values.node.gameId);
  assert.equal(view.study.valueStatus,stage);
  assert.deepEqual(view.path,[]);
  for(const row of q.values.rows){
    const r=actual.find(x=>x.combo===row.combo);
    assert.ok(r);
    assert.deepEqual(r.storedStrategy,row.strategy);
    assert.equal(r.compatibleMass,row.jointMass);
    assert.equal(r.evBb,stage==="ready"?row.ev:null);
    assert.equal(r.equity,stage==="deferred"?null:row.eq);
    assert.deepEqual(r.actionEvBb,stage==="ready"?row.actionEv:null);
  }
  return actual.length;
}

export async function policyCheck(page,dir,samples,previous){
  const f=fixture(samples,"turn");
  const queries=json(join(f.path,"queries.json")).queries.filter(x=>x.path.length===0);
  const ref=seat=>queries.find(x=>x.seat===seat);
  const result={id:f.key,reopened:Boolean(previous)};
  if(previous){assert.equal(previous,f.key);intact(dir,samples)}
  await page.getByRole("button",{name:/^(打开研究|Open study)$/i}).first().click();
  const shelf=page.locator(".study-files").first();
  await shelf.waitFor();
  if(!previous){
    const chooser=page.waitForEvent("filechooser");
    await shelf.getByRole("button",{name:/^(导入档案与回执|Import archive and receipt)$/i}).click();
    const fileChooser=await chooser;
    const received=page.waitForResponse(r=>r.url().includes("/api/compact/import?"));
    const then=performance.now();
    await fileChooser.setFiles(f.files);
    const reply=await received;
    const body=await reply.json();
    assert.equal(reply.status(),200,body.message);
    const row=body.entries.find(e=>e.receipt.manifestSha256===f.key);
    assert.equal(row?.available,true);
    assert.equal(row.receipt.publicationOrigin,"policy-import/1");
    assert.equal(row.receipt.gameId,f.receipt.gameId);
    result.importMs=elapsed(then);
    intact(dir,samples);
  }
  const link=shelf.locator('article[data-kind=managed] a[href$="study-'+f.key+'"]');
  await link.waitFor();
  const responses=[];
  const started=performance.now();
  const record=r=>{
    const url=new URL(r.url());
    if(url.pathname!=="/api/analysis/offline-turn"||url.searchParams.get("board")!=="study-"+f.key||url.searchParams.get("path"))return;
    responses.push(r.json().then(v=>({v,ms:elapsed(started)})).catch(()=>null));
  };
  page.on("response",record);
  await link.click();
  const metric=page.locator('[data-current-value="ev"]').first();
  await metric.waitFor({timeout:20000});
  if(await metric.getAttribute("data-state")==="deferred" && await metric.evaluate(e=>e.tagName)==="BUTTON") await metric.click();
  await page.locator('[data-current-value="ev"][data-state="ready"]').first().waitFor({timeout:20000});
  await page.locator('[data-current-value="eq"][data-state="ready"]').first().waitFor();
  result.visibleMs=elapsed(started);
  page.off("response",record);
  const views=(await Promise.all(responses)).filter(x=>x?.v.identity===f.key);
  const stages=["deferred","equity-ready","ready"];
  const actual=stages.map(stage=>views.find(x=>x.v.study.valueStatus===stage));
  assert.ok(actual.every(Boolean),"expected separate React strategy, EQ, EV replies: "+views.map(x=>x.v.study.valueStatus));
  const seat=actual[0].v.player;
  for(const [i,x] of actual.entries()){
    assert.equal(x.v.player,seat);
    assert.equal(x.v.study.provenance.policySha256,f.receipt.physicalPolicySha256);
    assert.equal(x.v.study.policyEvaluationProtocol,"fixed-policy-hybrid/1");
    if(i>0)assert.equal(x.v.study.evaluation.archiveSha256,f.key);
    checkRows(x.v,ref(seat),stages[i]);
  }
  const value=actual[2].v;
  const other=await page.evaluate(async ({key,seat})=>{
    const query=new URLSearchParams({profile:"solutions",board:"study-"+key,player:String(seat),path:"",values:"1"});
    return (await fetch("/api/analysis/offline-turn?"+query)).json();
  },{key:f.key,seat:1-seat});
  assert.equal(other.identity,f.key);
  assert.equal(other.study.evaluation.archiveSha256,f.key);
  assert.equal(other.player,1-seat);
  const count=checkRows(other,ref(1-seat),"ready");
  assert.deepEqual(value.study.evBb,ref(seat).values.node.ev);
  assert.deepEqual(value.study.equity,ref(seat).values.node.eq);
  return {...result,seat,timingMs:Object.fromEntries(stages.map((s,i)=>[s,actual[i].ms])),
    rows:[ref(seat).values.rows.length,count],evBb:value.study.evBb,eq:value.study.equity,
    evaluator:value.study.evaluation.evaluatorSha256,method:value.study.evaluation.method};
}
