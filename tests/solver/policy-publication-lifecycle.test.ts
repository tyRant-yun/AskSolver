import {test, type TestContext} from "node:test";
import assert from "node:assert/strict";
import {existsSync,mkdtempSync,readFileSync,writeFileSync,rmSync,statSync,utimesSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {spawnSync} from "node:child_process";
import {randomUUID} from "node:crypto";
import {archivePublicationIdentity,managedStudies} from "../../runtime/analysis/managed-studies.ts";

const digest="a".repeat(64);
const receipt={mode:"compact",manifestSha256:digest,gameId:"b".repeat(64),archiveBytes:4,
  board:["2c","3d","4h"],nodes:1,analysisProfile:"fixed-policy-lazy/1"};
function workspace(t:TestContext) {
  const root=mkdtempSync(join(tmpdir(),"policy-pub-"));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  return root;
}
function candidate(root:string) {
  const book=managedStudies(root),id=randomUUID(),path=join(book.library,id+".rls");
  writeFileSync(path,"good");
  return {book,id,path,target:join(book.library,digest+".rls"),journal:join(book.home,"gpu-publish.json"),
    identity:archivePublicationIdentity(path)};
}
test("fresh policy publication requires a producer-authenticated identity before journal creation",t=>{
  const x=candidate(workspace(t));
  assert.throws(()=>x.book.publishGpu(x.id,receipt,"fixture"),/身份/);
  assert(!existsSync(x.journal));assert(!existsSync(x.target));
  assert.equal(readFileSync(x.path,"utf8"),"good");
});
test("legacy identity-less journal cannot register a same-size unknown file",t=>{
  const root=workspace(t),x=candidate(root);
  writeFileSync(x.journal,JSON.stringify({id:x.id,receipt,title:"old"}));
  const reopened=managedStudies(root);
  assert(reopened.ownsPublication(x.id));assert(!reopened.ownsPublication(randomUUID()));
  assert.equal(reopened.list().entries.length,0);
  assert.throws(()=>reopened.ensureWritable(),/恢复/);
  assert.equal(readFileSync(x.path,"utf8"),"good");assert(existsSync(x.journal));
});
test("unknown target is never overwritten, removed, or silently registered",t=>{
  const x=candidate(workspace(t));
  writeFileSync(x.target,"evil");
  assert.throws(()=>x.book.publishGpu(x.id,receipt,"fixture",x.identity),/原档|存在|冲突/);
  assert.equal(readFileSync(x.target,"utf8"),"evil");
  assert.equal(readFileSync(x.path,"utf8"),"good");
  assert(existsSync(x.journal));assert.equal(x.book.list().entries.length,0);
});
test("fresh commit returns after visible catalog and exact archive, then removes only its own pending source",t=>{
  const root=workspace(t),x=candidate(root);
  const frozen=join(root,"owned-freeze");writeFileSync(frozen,"policy");
  x.book.publishGpu(x.id,receipt,"fixture",x.identity);
  assert.equal(readFileSync(x.target,"utf8"),"good");
  assert(!existsSync(x.path)); assert(!existsSync(x.journal));
  assert.equal(managedStudies(root).list().entries[0].receipt.manifestSha256,digest);
  assert.equal(readFileSync(frozen,"utf8"),"policy","catalog does not retire the producer lease");
});
for (const phase of ["after-journal","after-archive","after-catalog","after-commit-marker"] as const) {
 test("abrupt child process exits after "+phase+"; requires independent auth before resuming",async t=>{
   const root=workspace(t),x=candidate(root),frozen=join(root,"owned-freeze");
   writeFileSync(frozen,"policy");
   const child=spawnSync(process.execPath,["--import","tsx",join(import.meta.dirname,"policy-publication-crash-child.ts"),root,x.id,phase],{encoding:"utf8",timeout:10000});
   assert(child.signal==="SIGKILL"||(process.platform==="win32"&&child.status!==0),JSON.stringify({status:child.status,signal:child.signal,stderr:child.stderr}));
   assert.equal(readFileSync(join(root,"last-phase"),"utf8"),phase);
   assert(existsSync(x.journal));assert.equal(readFileSync(frozen,"utf8"),"policy");
   const reopened=managedStudies(root);
   assert.throws(()=>reopened.ensureWritable(),/恢复/);
   if(phase==="after-catalog"||phase==="after-commit-marker"){
     assert.equal(reopened.list().entries[0].available,false);
     assert.throws(()=>reopened.find(digest),/待认证/);
   }
   const pending=reopened.pendingPublication();
   assert.equal(pending?.id,x.id);
   let authentic=0;
   // This is a four-byte synthetic independently known source, not real archive evidence.
   await reopened.recoverAuthenticatedPublication(async p=>{
     authentic++;assert.equal(readFileSync(p.archive,"utf8"),"good");
     return archivePublicationIdentity(p.archive);
   });
   assert.equal(authentic,1);
   assert.equal(readFileSync(x.target,"utf8"),"good");
   assert(!existsSync(x.path));assert(!existsSync(x.journal));
   assert.equal(reopened.list().entries.length,1);
   assert.equal(managedStudies(root).list().entries.length,1);
   assert.equal(readFileSync(frozen,"utf8"),"policy");
 });
}
test("a same-size tampered pending target cannot be blessed when independent verifier fails",async t=>{
  const root=workspace(t),x=candidate(root);
  const book=managedStudies(root,{checkpoint(phase){if(phase==="after-archive")throw Error("synthetic crash");}});
  assert.throws(()=>book.publishGpu(x.id,receipt,"fixture",x.identity),/synthetic/);
  // Force the same mtime, demonstrating why even persisted metadata is not independent authentication.
  const p=x.target,st=statSync(p);
  writeFileSync(p,"evil");utimesSync(p,st.atime,st.mtime);
  const reopened=managedStudies(root);
  await assert.rejects(async()=>reopened.recoverAuthenticatedPublication(async q=>{
    assert.equal(readFileSync(q.archive,"utf8"),"good");
    return archivePublicationIdentity(q.archive);
  }));
  assert(existsSync(x.journal));assert.equal(readFileSync(x.target,"utf8"),"evil");
  assert.equal(reopened.list().entries.length,0);
});
test("catalog disk-full failure retains authenticated archive & frozen source for recovery",async t=>{
  const root=workspace(t),x=candidate(root),frozen=join(root,"owned-freeze");
  writeFileSync(frozen,"policy");
  const book=managedStudies(root,{checkpoint(phase){if(phase==="after-archive")throw Object.assign(Error("synthetic disk full"),{code:"ENOSPC"});}});
  assert.throws(()=>book.publishGpu(x.id,receipt,"fixture",x.identity),/disk full/);
  assert(existsSync(x.journal));assert.equal(readFileSync(x.target,"utf8"),"good");
  assert.equal(book.list().entries.length,0);
  assert.equal(readFileSync(frozen,"utf8"),"policy");
  const reopened=managedStudies(root);
  await reopened.recoverAuthenticatedPublication(async p=>{
    assert.equal(readFileSync(p.archive,"utf8"),"good");return archivePublicationIdentity(p.archive);
  });
  assert.equal(reopened.list().entries.length,1);assert(!existsSync(x.journal));
  assert.equal(readFileSync(frozen,"utf8"),"policy");
});

test("cancellation after the journal is staged cannot delete a frozen source or fabricate completion",async t=>{
  const root=workspace(t),x=candidate(root),frozen=join(root,"owned-freeze");
  writeFileSync(frozen,"policy");
  const book=managedStudies(root,{checkpoint(phase){if(phase==="after-journal")throw new DOMException("cancelled","AbortError");}});
  assert.throws(()=>book.publishGpu(x.id,receipt,"fixture",x.identity),/cancelled/);
  assert(existsSync(x.journal));assert(!existsSync(x.target));assert.equal(readFileSync(x.path,"utf8"),"good");
  assert.equal(book.list().entries.length,0);assert.equal(readFileSync(frozen,"utf8"),"policy");
  const reopened=managedStudies(root);
  await reopened.recoverAuthenticatedPublication(async p=>{
    assert.equal(readFileSync(p.archive,"utf8"),"good");return archivePublicationIdentity(p.archive);
  });
  assert.equal(reopened.list().entries.length,1);assert.equal(readFileSync(frozen,"utf8"),"policy");
});