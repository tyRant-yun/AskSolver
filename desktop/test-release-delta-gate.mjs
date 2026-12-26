import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {generateKeyPairSync,createHash} from "node:crypto";
import {tmpdir} from "node:os";
import {join,dirname} from "node:path";
import {fileURLToPath} from "node:url";
import {mkdtempSync,writeFileSync,readFileSync,existsSync,rmSync,mkdirSync,renameSync} from "node:fs";
import {releaseBaseline} from "./release-baseline-policy.mjs";
const tool=join(dirname(fileURLToPath(import.meta.url)),"update-release.mjs");
const zip="AskSolver-policy-win-x64.zip", delta="AskSolver-policy-win-x64.delta";
const hash=x=>createHash("sha256").update(x).digest("hex");
// Two real stored ZIP32 entries; CRCs use the standard ZIP polynomial.
function archive(bodies) {
 const lp=[],cp=[];let off=0;
 for(const [name,b] of bodies){
  const n=Buffer.from(name),h=Buffer.alloc(30),c=Buffer.alloc(46);
  let crc=-1; for(const v of b){crc^=v;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
  h.writeUInt32LE(0x04034b50);h.writeUInt16LE(20,4);h.writeUInt32LE(~crc>>>0,14);
  h.writeUInt32LE(b.length,18);h.writeUInt32LE(b.length,22);h.writeUInt16LE(n.length,26);
  c.writeUInt32LE(0x02014b50);c.writeUInt16LE(20,4);c.writeUInt16LE(20,6);h.copy(c,16,14,28);
  c.writeUInt32LE(off,42);lp.push(h,n,b);cp.push(c,n);off+=h.length+n.length+b.length;
 }
 const cd=Buffer.concat(cp),e=Buffer.alloc(22);e.writeUInt32LE(0x06054b50);e.writeUInt16LE(bodies.length,8);e.writeUInt16LE(bodies.length,10);e.writeUInt32LE(cd.length,12);e.writeUInt32LE(off,16);return Buffer.concat([...lp,cd,e]);
}
test("first release: reject invalid stdin without disclosure, wrong sequence and extra arguments",()=>{
 const root=mkdtempSync(join(tmpdir(),"policy-first-"));
 try {
  const output=join(root,"out");
  const input="synthetic-invalid-input-do-not-print";
  const run=(...args)=>execFileSync(process.execPath,[tool,...args],{input,stdio:"pipe"});
  const sign=["sign-first","-","1",output,"v1.0.0",join(root,zip),join(root,"ReleasePin.cs")];
  assert.throws(()=>run(...sign),e=>/Invalid release signing key/.test(e.stderr) &&
    !e.stderr.includes(input) && !e.stdout.includes(input));
  assert.throws(()=>run(...sign,"prior"),/no predecessor/);
  assert.throws(()=>run("verify-first","-","2",output,"v1.0.0"),/serial 1/);
  assert.throws(()=>run("verify","-","1",output,"v1.0.0"),/verify-first/);
  assert.ok(!existsSync(output));
 } finally {rmSync(root,{recursive:true,force:true});}
});
test("release gate: signed adjacent assets, omitted/single/altered and no-gain cases",()=>{
 const root=mkdtempSync(join(tmpdir(),"solver-delivery-"));
 try{
 const pem=join(root,"test-only.pem"),pub=join(root,"pub.pem");
 const kp=generateKeyPairSync("rsa",{modulusLength:3072});writeFileSync(pub,kp.publicKey.export({type:"spki",format:"pem"}));writeFileSync(pem,kp.privateKey.export({type:"pkcs8",format:"pem"}),{mode:0o600});
 const run=(...args)=>execFileSync(process.execPath,[tool,...args.map(String)],{encoding:"utf8",stdio:"pipe"});
 const history=join(root,"history.json");
 const feed=tags=>writeFileSync(history,JSON.stringify(tags.map(tag_name=>({tag_name,draft:false,prerelease:false,assets:[zip,"AskSolver-policy-win-x64.ticket"].map(name=>({name,state:"uploaded"}))}))));
 function pack(i,prev,same){const build=join(root,"b"+i),out=join(root,"r"+i);mkdirSync(build);
 const p=join(build,zip),pin=join(build,"ReleasePin.cs");const z=archive([["node.exe",Buffer.alloc(65536,same?80:42)],["ui.txt",Buffer.from("version "+i)]]);
 run("anchor",pub,i,pin);writeFileSync(p,z);writeFileSync(p+".build.json",JSON.stringify({productVersion:"0.0."+i,serial:i,sha256:hash(z),anchor:hash(readFileSync(pin))}));
 feed(i===1?[]:Array.from({length:i-1},(_,j)=>"v0.0."+(j+1)));
 const args=[pem,i,out,"v0.0."+i,p,pin];
 const metadata=JSON.parse(readFileSync(p+".build.json","utf8"));
 metadata.channel="asksolver/tyRant-yun/AskSolver/win-x64/policy/1";
 if(!prev){
   metadata.productCommit="a".repeat(40);
   for(const v of ["standard","offline"]) {
     writeFileSync(join(build,"AskSolver-"+v+".exe"),v);
     metadata[v]=hash(v);
   }
 }
 for(const productVersion of [undefined,"0.0.999"]) {
   writeFileSync(p+".build.json",JSON.stringify({...metadata,productVersion}));
   assert.throws(()=>run(prev?"sign":"sign-first",...args),/Stable release tag differs from the packaged product version/);
   assert.ok(!existsSync(out),"rejected version must not emit release assets");
 }
 writeFileSync(p+".build.json",JSON.stringify(metadata));
 assert.throws(()=>run("sign",...args));
 if(prev) assert.throws(()=>run("sign",...args,"--no-compatible-base","v0.0."+(i-1)+" claimed missing",history));
 if(prev)run("sign",...args,prev,"v0.0."+(i-1),history);
 else execFileSync(process.execPath,[tool,"sign-first","-",...args.slice(1).map(String)],{input:readFileSync(pem),stdio:"pipe"});
 return out;}
 const a=pack(1,null,true),b=pack(2,a,true),c=pack(3,b,false);
 const gate=(i,d,...args)=>{feed(i===1?[]:Array.from({length:i-1},(_,j)=>"v0.0."+(j+1)));return JSON.parse(run("verify",pub,i,d,"v0.0."+i,...args,history));};
 assert.throws(()=>gate(2,b)); // Old verify silently succeeded even with no previous-release assessment.
 assert.equal(gate(2,b,a,"v0.0.1").decision,"delta");
 assert.throws(()=>gate(2,b,a,"v0.0.7"));
 const d=join(b,delta),ticket=d+".ticket";const original=readFileSync(d);renameSync(ticket,ticket+".bak");assert.throws(()=>gate(2,b,a,"v0.0.1"));
 renameSync(d,d+".bak");assert.throws(()=>gate(2,b,a,"v0.0.1"));renameSync(ticket+".bak",ticket);renameSync(d+".bak",d);
 const corrupted=Buffer.from(original);corrupted[0]^=1;writeFileSync(d,corrupted);assert.throws(()=>gate(2,b,a,"v0.0.1"));writeFileSync(d,original);
 const dt=readFileSync(ticket,"utf8");writeFileSync(ticket,dt.slice(0,-10));assert.throws(()=>gate(2,b,a,"v0.0.1"));writeFileSync(ticket,dt);
 assert.ok(!existsSync(join(c,delta)));assert.equal(gate(3,c,b,"v0.0.2").decision,"no-savings");
 assert.throws(()=>gate(3,c,"--no-compatible-base"));
 assert.throws(()=>gate(3,c,"--no-compatible-base","v0.0.2 unavailable locally"));assert.throws(()=>gate(2,b,"--no-compatible-base","First signed rollout on this channel"));
 const first=()=>JSON.parse(run("verify-first",pub,1,a,"v0.0.1"));
 assert.equal(first().decision,"first");
 assert.throws(()=>gate(1,a,"--no-compatible-base","First signed rollout on this channel"));
 writeFileSync(join(a,delta),"stale");assert.throws(first,/delta assets/);rmSync(join(a,delta));
 const exe=join(a,"AskSolver-0.0.1-win-x64-offline.exe");
 writeFileSync(exe,"changed");assert.throws(first,/Installer identity/);writeFileSync(exe,"offline");
 writeFileSync(join(a,zip),"bad ZIP");assert.throws(first,/signed length/);
 }finally{rmSync(root,{recursive:true,force:true});}
});

test("release history policy: minor upgrade remains mandatory; only evidenced exceptions", async()=>{
 const root=mkdtempSync(join(tmpdir(),"solver-history-policy-"));
 const file=join(root,"feed.json");
 const release=(tag_name,assets=[zip,"AskSolver-policy-win-x64.ticket"],extra={})=>({
  tag_name,draft:false,prerelease:false,assets:assets.map(name=>({name,state:"uploaded"})),...extra
 });
 const feed=rows=>writeFileSync(file,JSON.stringify([rows]));
 try {
  feed([release("v0.3.8",["Riverline-win-x64.zip","Riverline-win-x64.ticket"])]);
  await assert.rejects(releaseBaseline("v0.3.9","base","v0.3.8",file));
  await assert.rejects(releaseBaseline("v0.3.9","--no-compatible-base","First signed rollout",file));
  feed([release("v0.3.3"),release("v0.3.4"),release("v0.3.5",["Riverline-win-x64.zip"]),release("v0.4.0-rc.1",[],{prerelease:true}),release("v0.4.0",[],{draft:true})]);
  assert.equal((await releaseBaseline("v0.4.0","base","v0.3.4",file)).previousStableTag,"v0.3.4");
  await assert.rejects(releaseBaseline("v0.4.0","base","v0.3.3",file),/immediately preceding/);
  await assert.rejects(releaseBaseline("v0.4.0","--no-compatible-base","v0.3.4 unavailable locally",file),/cannot waive/);
  assert.equal((await releaseBaseline("v1.0.0","--no-compatible-base","Major compatibility change from v0.3.4",file)).exception,"major-version");
  feed([release("v0.3.4",[zip])]);
  assert.equal((await releaseBaseline("v0.4.0","--no-compatible-base","v0.3.4 missing signed ticket",file)).exception,"missing-published-baseline");
  feed([release("v0.3.4")]);
  await assert.rejects(releaseBaseline("v0.4.0","--no-compatible-base","v0.3.4 baseline lost locally",file));
 } finally { rmSync(root,{recursive:true,force:true}); }
});
