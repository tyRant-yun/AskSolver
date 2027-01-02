import test from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync } from "node:crypto";
import { createServer } from "node:http";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { startRuntime } from "../../runtime/server.ts";
import { officialNoticeUrl, noticePath, noticeResponse, type NoticeFeed } from "../../contracts/notices.ts";
import { signEnvelope } from "../../scripts/notice-operator.ts";

test("actual desktop HTTP route persists signed notice reads across service restart and removes withdrawn revision", async t=>{
  const directory=await mkdtemp(join(tmpdir(),"notice-route-proof-"));
  const pair=generateKeyPairSync("rsa",{modulusLength:3072}); // test process only
  const keys={fixture:pair.publicKey.export({type:"spki",format:"pem"}).toString()};
  const privatePem=pair.privateKey.export({type:"pkcs8",format:"pem"}).toString();
  const now=Date.now(),stamp=(x:number)=>new Date(x).toISOString().replace(/\.\d{3}Z$/,"Z");let clock=now;
  const baseFeed:NoticeFeed={protocol:"asksolver.notice/1",generation:1,issuedAt:stamp(now-5000),validUntil:stamp(now+86400000),notices:[],publication:{audience:officialNoticeUrl,genesisDigest:null,previousDigest:null,lifetimeIds:[]}};
  const genesisWire=signEnvelope(baseFeed,"fixture",privatePem,keys).wire;
  const payloadDigest=(wire:string)=>createHash("sha256").update(Buffer.from(JSON.parse(wire).payload,"base64")).digest("hex");
  const genesisDigest=payloadDigest(genesisWire);
  let feed:NoticeFeed={...baseFeed,generation:2,issuedAt:stamp(now-1000),validUntil:stamp(now-1000+180*86400000),notices:[{id:"route-fixture",revision:1,category:"product",severity:"important",status:"active",platforms:["win32"],channels:["stable"],minVersion:"0.3.8",maxVersion:"0.3.8",publishedAt:stamp(now-1000),expiresAt:stamp(now+60000),text:{en:{title:"Route fixture",summary:"Verified notice"},"zh-CN":{title:"通知样例",summary:"验证公告"}}}],publication:{audience:officialNoticeUrl,genesisDigest,previousDigest:genesisDigest,lifetimeIds:["route-fixture"]}};
  let wire=signEnvelope(feed,"fixture",privatePem,keys).wire, pulls=0;
  const fixture=createServer((req,res)=>{assert.equal(req.url,"/feed");pulls++;res.setHeader("Content-Type","application/json");res.end(wire);});
  await new Promise<void>(r=>fixture.listen(0,"127.0.0.1",r));
  const endpoint="http://127.0.0.1:"+(fixture.address() as {port:number}).port+"/feed";
  const start=async()=>{
    const rt=startRuntime({port:0,serve:true,directory,workspaceId:"notice-route-fixture",desktopUiCulture:"en",noticeOptions:{version:"0.3.8",channel:"stable",platform:"win32",keys,genesisDigest,clock:()=>clock,transport:async(_etag,signal)=>{const response=await fetch(endpoint,{signal,redirect:"error"});assert.equal(response.status,200);return {status:200,wire:await response.text()};}}});
    if(!rt.server.listening)await new Promise<void>(r=>rt.server.once("listening",r));
    const base="http://127.0.0.1:"+(rt.server.address() as {port:number}).port;
    const session=await (await fetch(base+"/api/analysis/session")).json() as {token:string};
    const command=async (body:unknown,token=session.token)=>fetch(base+noticePath,{method:"POST",headers:{"Content-Type":"application/json",Origin:base,"X-Riverline-Session":token},body:JSON.stringify(body)});
    const get=async(body:unknown={op:"get"})=>{const response=await command(body);assert.equal(response.status,200);return noticeResponse.parse(await response.json());};
    return {rt,base,command,get};
  };
  let app: Awaited<ReturnType<typeof start>>;
  t.after(async()=>{try{await app?.rt.close();}finally{await new Promise<void>(r=>fixture.close(()=>r()));await rm(directory,{recursive:true,force:true});}});
  app=await start();
  const wait=async(predicate:(snapshot:ReturnType<typeof noticeResponse.parse>)=>boolean)=>{
    for(let i=0;i<100;i++){const snap=await app.get();if(predicate(snap))return snap;await new Promise(r=>setTimeout(r,20));}
    throw Error("Notice HTTP state did not settle");
  };
  assert.equal((await app.command({op:"get"},"bad-token")).status,403);
  assert.equal((await app.get()).configured,true);
  const before=await wait(x=>x.remote.length===1);assert.equal(before.remote[0].read,false);assert.equal(pulls,1);
  const prompted=await app.get({op:"markPrompted",notices:[{id:"route-fixture",revision:1},{id:"bogus",revision:1}]});assert.equal(prompted.remote[0].startupSeen,true);assert.equal(prompted.remote[0].read,false);
  const receipts=JSON.parse(await readFile(join(directory,"notices.prompt.v1.json"),"utf8"));assert.deepEqual(receipts,{"route-fixture":1});
  await app.rt.close();app=await start();
  const seen=await wait(x=>x.status==="fresh"&&x.remote.length===1);assert.equal(seen.remote[0].startupSeen,true);assert.equal(seen.remote[0].read,false);
  const marked=await app.get({op:"markRead",id:"route-fixture",revision:1});assert.equal(marked.remote[0].read,true);
  const persisted=JSON.parse(await readFile(join(directory,"notices.local.v2.json"),"utf8"));assert.equal(persisted.read["route-fixture"],1);
  const oldBase=app.base;await app.rt.close();app=await start();assert.notEqual(app.base,oldBase);
  const restarted=await wait(x=>x.remote.length===1&&x.status==="fresh");assert.equal(restarted.remote[0].read,true);
  clock+=5000;feed={...feed,generation:3,issuedAt:stamp(clock),notices:[{...feed.notices[0],revision:2,status:"withdrawn"}],publication:{...feed.publication!,previousDigest:payloadDigest(wire)}};wire=signEnvelope(feed,"fixture",privatePem,keys).wire;
  const oldPulls=pulls;await app.get({op:"refresh"});const withdrawn=await wait(x=>x.remote.length===0&&x.status==="fresh"&&pulls>oldPulls);assert.equal(withdrawn.history.length,0);
  await app.rt.close();app=await start();const cold=await wait(x=>x.status==="fresh");assert.equal(cold.remote.length,0);assert.equal(cold.history.length,0);
  const ledger=JSON.parse(await readFile(join(directory,"notices.trust.v2.json"),"utf8"));assert.equal(JSON.parse(ledger.payload).generation,3);assert.equal(ledger.digest,payloadDigest(wire));
});
