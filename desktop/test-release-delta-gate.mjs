import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {generateKeyPairSync,createHash} from "node:crypto";
import {tmpdir} from "node:os";
import {join,dirname} from "node:path";
import {fileURLToPath} from "node:url";
import {mkdtempSync,writeFileSync,readFileSync,existsSync,rmSync,mkdirSync,renameSync} from "node:fs";
const tool=join(dirname(fileURLToPath(import.meta.url)),"update-release.mjs");
const zip="Riverline-win-x64.zip", delta="Riverline-win-x64.delta";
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
test("release gate: signed adjacent assets, omitted/single/altered and no-gain cases",()=>{
 const root=mkdtempSync(join(tmpdir(),"solver-delivery-"));
 try{
 const pem=join(root,"test-only.pem"),pub=join(root,"pub.pem");
 const kp=generateKeyPairSync("rsa",{modulusLength:3072});writeFileSync(pub,kp.publicKey.export({type:"spki",format:"pem"}));writeFileSync(pem,kp.privateKey.export({type:"pkcs8",format:"pem"}),{mode:0o600});
 const run=(...args)=>execFileSync(process.execPath,[tool,...args.map(String)],{encoding:"utf8",stdio:"pipe"});
 function pack(i,prev,same){const build=join(root,"b"+i),out=join(root,"r"+i);mkdirSync(build);
 const p=join(build,zip),pin=join(build,"ReleasePin.cs");const z=archive([["node.exe",Buffer.alloc(65536,same?80:42)],["ui.txt",Buffer.from("version "+i)]]);
 run("anchor",pub,i,pin);writeFileSync(p,z);writeFileSync(p+".build.json",JSON.stringify({serial:i,sha256:hash(z),anchor:hash(readFileSync(pin))}));
 run("sign",pem,i,out,"v0.0."+i,p,pin,...prev?[prev]:[]);return out;}
 const a=pack(1,null,true),b=pack(2,a,true),c=pack(3,b,false);
 const gate=(i,d,...args)=>JSON.parse(run("verify",pub,i,d,"v0.0."+i,...args));
 assert.throws(()=>gate(2,b)); // Old verify silently succeeded even with no previous-release assessment.
 assert.equal(gate(2,b,a,"v0.0.1").decision,"delta");
 assert.throws(()=>gate(2,b,a,"v0.0.7"));
 const d=join(b,delta),ticket=d+".ticket";const original=readFileSync(d);renameSync(ticket,ticket+".bak");assert.throws(()=>gate(2,b,a,"v0.0.1"));
 renameSync(d,d+".bak");assert.throws(()=>gate(2,b,a,"v0.0.1"));renameSync(ticket+".bak",ticket);renameSync(d+".bak",d);
 const corrupted=Buffer.from(original);corrupted[0]^=1;writeFileSync(d,corrupted);assert.throws(()=>gate(2,b,a,"v0.0.1"));writeFileSync(d,original);
 const dt=readFileSync(ticket,"utf8");writeFileSync(ticket,dt.slice(0,-10));assert.throws(()=>gate(2,b,a,"v0.0.1"));writeFileSync(ticket,dt);
 assert.ok(!existsSync(join(c,delta)));assert.equal(gate(3,c,b,"v0.0.2").decision,"no-savings");
 assert.throws(()=>gate(3,c,"--no-compatible-base"));assert.throws(()=>gate(2,b,"--no-compatible-base","First signed rollout on this channel"));
 assert.equal(gate(1,a,"--no-compatible-base","First signed rollout on this channel").decision,"declared-no-compatible-base");
 }finally{rmSync(root,{recursive:true,force:true});}
});
