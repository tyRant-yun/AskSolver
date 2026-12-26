// Release-time gate only; the Windows updater and its archives remain unchanged.
import {createHash,verify} from "node:crypto";
import {readFile,stat} from "node:fs/promises";
import {join} from "node:path";
import {buildDelta} from "./update-delta.mjs";

const zip="AskSolver-policy-win-x64.zip", ticket="AskSolver-policy-win-x64.ticket";
const patch="AskSolver-policy-win-x64.delta", patchTicket=patch+".ticket";
const protocol="asksolver/tyRant-yun/AskSolver/win-x64/policy/1";
const sha=data=>createHash("sha256").update(data).digest("hex");
async function bounded(path,max){
 const s=await stat(path); if(!s.isFile()||s.size<1||s.size>max)throw Error("Invalid release asset: "+path);
 const buf=await readFile(path); if(buf.length!==s.size)throw Error("Release asset changed while reading"); return buf;
}
async function present(path){try{await stat(path);return true;}catch(e){if(e.code==="ENOENT")return false;throw e;}}
function checkSignature(text,sig,key){
 const raw=Buffer.from(sig,"base64");
 if(raw.toString("base64")!==sig||!verify("RSA-SHA256",Buffer.from(text),key,raw))throw Error("Invalid release asset signature");
}
function targetReplay(base,wire,targetSize){
 if(!wire.subarray(0,8).equals(Buffer.from("RLDP0001")))throw Error("Invalid delta format");
 let p=8,n=0,records=0;const h=createHash("sha256");
 while(p<wire.length){
  if(p+8>wire.length||++records>8193)throw Error("Invalid delta records");
  const off=wire.readInt32LE(p),len=wire.readInt32LE(p+4);p+=8;
  if(len<=0||len>targetSize-n||off< -1||(off===-1?p+len>wire.length:off+len>base.length))throw Error("Invalid delta span");
  h.update(off===-1?wire.subarray(p,p+len):base.subarray(off,off+len));
  if(off===-1)p+=len; n+=len;
 }
 if(n!==targetSize)throw Error("Unexpected rebuilt length");return h.digest("hex");
}
// The release owner selects the immediately preceding stable release from the feed.
// The expected tag is supplied independently of the downloaded base directory.
export async function verifyDelivery({out,key,serial,tag,bytes,digest,sigLength,baseDir,expected,maxBytes}){
 const hasFile=await present(join(out,patch)),hasTicket=await present(join(out,patchTicket));
 if(hasFile!==hasTicket)throw Error("Incomplete delta attachment pair");
 if(!baseDir||!expected)throw Error("Pass the prior signed release directory and expected tag, or --no-compatible-base plus a documented reason");
 if(baseDir==="--no-compatible-base"){
  if(hasFile||!expected.trim()||expected.trim().length<12||expected.length>500)throw Error("Invalid no-base disposition");
  return {decision:"declared-no-compatible-base",reason:expected.trim()};
 }
 if(!/^v\d+\.\d+\.\d+$/.test(expected))throw Error("Expected actual preceding stable release tag");
 const f=(await bounded(join(baseDir,ticket),8192)).toString("utf8").split("\n");
 if(f.length!==6||f[0]!==protocol||!(/^[1-9]\d{0,8}$/.test(f[1]))||Number(f[1])>=Number(serial)||f[2]!==expected||!(/^[1-9]\d{0,8}$/.test(f[3]))||Number(f[3])>maxBytes||!(/^[a-f0-9]{64}$/.test(f[4])))throw Error("Incompatible previous signed ticket");
 checkSignature(f.slice(0,5).join("\n"),f[5],key);
 const base=await bounded(join(baseDir,zip),maxBytes);
 if(base.length!==Number(f[3])||sha(base)!==f[4])throw Error("Previous ZIP does not match its signed ticket");
 const prefix=[protocol+"/delta/1",serial,tag,digest,f[4]];
 if(!hasFile){
  const target=await bounded(join(out,zip),maxBytes);if(target.length!==bytes||sha(target)!==digest)throw Error("Target ZIP changed");
  const {delta}=buildDelta(base,target);
  const candidateWireBytes=prefix.concat(delta.length,sha(delta)).join("\n").length+1+sigLength;
  if(delta.length+candidateWireBytes<bytes)throw Error("Beneficial signed delta missing: "+delta.length+" bytes before ticket");
  return {decision:"no-savings",baseTag:expected,baseSha256:f[4],candidateBytes:delta.length,candidateTicketBytes:candidateWireBytes};
 }
 const dt=await bounded(join(out,patchTicket),8192),df=dt.toString("utf8").split("\n");
 if(df.length!==8||prefix.some((v,i)=>String(v)!==df[i])||!(/^[1-9]\d{0,8}$/.test(df[5]))||Number(df[5])+dt.length>=bytes||!(/^[a-f0-9]{64}$/.test(df[6])))throw Error("Incompatible delta ticket");
 checkSignature(df.slice(0,7).join("\n"),df[7],key);
 const w=await bounded(join(out,patch),Number(df[5]));
 if(w.length!==Number(df[5])||sha(w)!==df[6]||targetReplay(base,w,bytes)!==digest)throw Error("Delta fails replay against signed target ZIP");
 return {decision:"delta",baseTag:expected,baseSha256:f[4],deltaSha256:df[6],deltaBytes:w.length,deltaTicketBytes:dt.length,savedBytes:bytes-w.length-dt.length};
}
