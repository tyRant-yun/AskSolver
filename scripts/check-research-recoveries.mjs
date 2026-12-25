/** Optional offline transfer proof, not a product/release acceptance gate. */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { lstatSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { gunzipSync } from "node:zlib";
const root=resolve(dirname(fileURLToPath(import.meta.url)),"..");
const sha=x=>createHash("sha256").update(x).digest("hex");
const hex=(x,n)=>typeof x==="string"&&new RegExp("^[a-f0-9]{"+n+"}$").test(x);
const required=(ok,reason)=>{if(!ok)throw Error(reason);};
const text=x=>typeof x==="string"&&x.trim().length>0;
export function loadRecoveries(){return JSON.parse(readFileSync(join(root,"contracts/delivery/research-recoveries.json"),"utf8"));}
export function validateRecoveries(data){
 required(data?.schema==="asksolver-research-recoveries/1"&&Array.isArray(data.entries)&&data.entries.length>0,"invalid recovery inventory");
 const ids=new Set(),files=new Set();
 for(const e of data.entries){
  required(typeof e.id==="string"&&/^[a-z][a-z0-9.-]+$/.test(e.id)&&!ids.has(e.id),"duplicate or invalid recovery ID");
  ids.add(e.id);
  required(e.repository==="AskSolver"&&["prototype","candidate"].includes(e.disposition)&&text(e.owner)&&text(e.basis)&&text(e.next),"unsupported recovery status or missing owner/next");
  required(Array.isArray(e.artifacts)&&e.artifacts.length>0,"missing recovery artifact");
  for(const a of e.artifacts){
   required(["git-bundle","gzip-patch","archive"].includes(a.kind),"unknown recovery transport");
   required(typeof a.file==="string"&&/^[A-Za-z0-9][A-Za-z0-9._-]+$/.test(a.file)&&!a.file.includes("..")&&!files.has(a.file),"unsafe or duplicate recovery filename");
   files.add(a.file);
   required(Number.isSafeInteger(a.bytes)&&a.bytes>0&&a.bytes<=64*1024*1024&&hex(a.sha256,64)&&hex(a.base,40),"missing bounded artifact size/digest/base");
   if(a.kind==="git-bundle")required(hex(a.head,40)&&typeof a.ref==="string"&&/^refs\/heads\/[A-Za-z0-9][A-Za-z0-9._/-]+$/.test(a.ref)&&!a.ref.includes("..")&&a.file.endsWith(".bundle"),"missing bundle head/ref");
   if(a.kind==="gzip-patch")required(hex(a.decodedSha256,64)&&a.file.endsWith(".patch.gz"),"missing decoded patch digest");
  }
 }
 return {transfers:ids.size,artifacts:files.size};
}
function git(repository,...args){return execFileSync("git",["-C",repository,...args],{encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();}
function patchCheck(repo,base,raw){
 const parent=resolve(tmpdir()),folder=mkdtempSync(join(parent,"ask-recovery-index-"));
 try{
  const env={...process.env,GIT_INDEX_FILE:join(folder,"index")};
  execFileSync("git",["-C",repo,"read-tree",base],{env,stdio:["ignore","pipe","pipe"]});
  execFileSync("git",["-C",repo,"apply","--cached","--check","-"],{env,input:raw,stdio:["pipe","pipe","pipe"]});
 }finally{
  required(dirname(resolve(folder))===parent&&basename(folder).startsWith("ask-recovery-index-"),"unsafe temporary index location");
  rmSync(folder,{recursive:true,force:true});
 }
}
export function verifyRecoveryArtifacts(data,directory,repo=root){
 const summary=validateRecoveries(data),baseDirectory=resolve(directory);
 required(lstatSync(baseDirectory).isDirectory(),"artifact root must be an ordinary directory");
 const results=[];
 for(const e of data.entries)for(const a of e.artifacts){
  const p=resolve(baseDirectory,a.file),st=lstatSync(p);
  required(dirname(p)===baseDirectory&&st.isFile()&&st.size===a.bytes,"artifact file/size mismatch: "+a.file);
  const bytes=readFileSync(p);
  required(sha(bytes)===a.sha256,"artifact digest mismatch: "+a.file);
  required(git(repo,"cat-file","-t",a.base)==="commit","missing exact recovery base");
  if(a.kind==="git-bundle"){
   git(repo,"bundle","verify",p);
   const heads=git(repo,"bundle","list-heads",p).split(/\r?\n/);
   required(heads.length===1&&heads[0]===a.head+" "+a.ref,"bundle head or ref differs");
   results.push({id:e.id,file:a.file,verified:"bundle-prerequisite-and-ref"});
  }else if(a.kind==="gzip-patch"){
   const decoded=gunzipSync(bytes,{maxOutputLength:8*1024*1024});
   required(sha(decoded)===a.decodedSha256,"decoded patch digest mismatch");
   patchCheck(repo,a.base,decoded);
   results.push({id:e.id,file:a.file,verified:"exact-base-isolated-index-apply-check"});
  }else results.push({id:e.id,file:a.file,verified:"archive-bytes-only"});
 }
 return {...summary,results,productAcceptance:false};
}
