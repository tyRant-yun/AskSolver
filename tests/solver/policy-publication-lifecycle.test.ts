import fs from "node:fs";
import {syncBuiltinESMExports} from "node:module";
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
  return {book,id,path,target:join(book.library,digest+".rls"),staged:join(book.home,"publication-"+id+".rls"),journal:join(book.home,"publication-v2.json"),legacy:join(book.home,"gpu-publish.json"),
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
  writeFileSync(x.legacy,JSON.stringify({id:x.id,receipt,title:"old"}));
  const reopened=managedStudies(root);
  assert(reopened.ownsPublication(x.id));assert(!reopened.ownsPublication(randomUUID()));
  assert.equal(reopened.list().entries.length,0);
  assert.throws(()=>reopened.ensureWritable(),/恢复/);
  assert.equal(readFileSync(x.path,"utf8"),"good");assert(existsSync(x.legacy));
});
test("rollback can save the identical archive before the public link and keep its own metadata",async t=>{
  const root=workspace(t),x=candidate(root);
  const current=managedStudies(root,{checkpoint(phase){if(phase==="after-archive")throw Error("stop");}});
  assert.throws(()=>current.publishGpu(x.id,{...receipt,publicationOrigin:"policy-import/1"},"new",x.identity),/stop/);
  assert(!existsSync(x.target));assert(!existsSync(x.legacy));
  // State left by a separately verified old writer, with its own object and title.
  writeFileSync(x.target,"good",{flag:"wx"});
  const saved={...receipt,jobId:randomUUID()};
  writeFileSync(join(x.book.home,"catalog.json"),JSON.stringify([{title:"renamed",created:"old",trash:true,receipt:saved}]));
  const next=managedStudies(root);
  await next.recoverAuthenticatedPublication(async p=>{
    assert.equal(readFileSync(p.archive,"utf8"),"good");return archivePublicationIdentity(p.archive);
  });
  const entries=managedStudies(root).list().entries;
  assert.equal(entries.length,1);assert.equal(entries[0].title,"renamed");
  assert.equal(entries[0].trash,true);assert.deepEqual(entries[0].receipt,saved);
  assert(!existsSync(x.staged));assert(!existsSync(x.path));assert(!existsSync(x.journal));
});

test("a rollback journal and the interrupted new journal must each authenticate, without stealing either source",async t=>{
  const root=workspace(t),x=candidate(root);
  const current=managedStudies(root,{checkpoint(phase){if(phase==="after-archive")throw Error("stop");}});
  assert.throws(()=>current.publishGpu(x.id,receipt,"new",x.identity),/stop/);
  const id=randomUUID(),path=join(x.book.library,id+".rls"),other={...receipt,manifestSha256:"c".repeat(64)};
  writeFileSync(path,"old!");
  const raw=JSON.stringify({id,receipt:other,title:"old",identity:archivePublicationIdentity(path)});
  writeFileSync(x.legacy,raw,{flag:"wx"});
  const next=managedStudies(root);
  assert(next.ownsPublication(id)&&next.ownsPublication(x.id));
  await next.recoverAuthenticatedPublication(async p=>{
    assert.equal(p.id,x.id);assert.equal(readFileSync(p.archive,"utf8"),"good");return archivePublicationIdentity(p.archive);
  });
  assert.equal(readFileSync(x.legacy,"utf8"),raw);assert.throws(()=>next.ensureWritable());
  assert.equal(next.pendingPublication()?.id,id);
  await assert.rejects(next.recoverAuthenticatedPublication(async ()=>{throw Error("stopped")}),/stopped/);
  assert.equal(readFileSync(x.legacy,"utf8"),raw);
  await next.recoverAuthenticatedPublication(async p=>{
    assert.equal(p.id,id);assert.equal(readFileSync(p.archive,"utf8"),"old!");return archivePublicationIdentity(p.archive);
  });
  assert(!existsSync(x.legacy));assert(!existsSync(x.journal));
  assert.equal(readFileSync(next.find(other.manifestSha256)!.archive,"utf8"),"old!");
  assert.equal(readFileSync(next.find(digest)!.archive,"utf8"),"good");
  next.ensureWritable();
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
for (const phase of ["after-journal","after-archive","after-catalog","after-public-link","after-commit-marker","after-source-unlink"] as const) {
 test("abrupt child process exits after "+phase+"; requires independent auth before resuming",async t=>{
   const root=workspace(t),x=candidate(root),frozen=join(root,"owned-freeze");
   writeFileSync(frozen,"policy");
   const child=spawnSync(process.execPath,["--import","tsx",join(import.meta.dirname,"policy-publication-crash-child.ts"),root,x.id,phase],{encoding:"utf8",timeout:10000});
   assert(child.signal==="SIGKILL"||(process.platform==="win32"&&child.status!==0),JSON.stringify({status:child.status,signal:child.signal,stderr:child.stderr}));
   assert.equal(readFileSync(join(root,"last-phase"),"utf8"),phase);
   assert(existsSync(x.journal));assert.equal(readFileSync(frozen,"utf8"),"policy");
   const reopened=managedStudies(root);
   assert.throws(()=>reopened.ensureWritable(),/恢复/);
   assert(!existsSync(x.legacy),"v0.3.8 must never attempt to resume the link pair");
   if(phase==="after-archive"||phase==="after-catalog"){
     assert(!existsSync(x.target));assert.equal(readFileSync(x.staged,"utf8"),"good");
   }
   if(phase==="after-public-link")assert.equal(readFileSync(x.target,"utf8"),"good");
   if(phase!=="after-journal"&&phase!=="after-archive"){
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
   assert(!existsSync(x.path));assert(!existsSync(x.journal));assert(!existsSync(x.staged));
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
  const p=x.staged,st=statSync(p);
  writeFileSync(p,"evil");utimesSync(p,st.atime,st.mtime);
  const reopened=managedStudies(root);
  await assert.rejects(async()=>reopened.recoverAuthenticatedPublication(async q=>{
    assert.equal(readFileSync(q.archive,"utf8"),"good");
    return archivePublicationIdentity(q.archive);
  }));
  assert(existsSync(x.journal));assert.equal(readFileSync(x.staged,"utf8"),"evil");
  assert.equal(reopened.list().entries.length,0);
});
test("a public link replaced after catalog readback is preserved and cannot receive an ACK",async t=>{
  const root=workspace(t),x=candidate(root);
  const book=managedStudies(root,{checkpoint(phase){if(phase==="after-public-link")throw Error("stop");}});
  assert.throws(()=>book.publishGpu(x.id,receipt,"fixture",x.identity),/stop/);
  rmSync(x.target);writeFileSync(x.target,"evil",{flag:"wx"});
  const reopened=managedStudies(root);
  await assert.rejects(reopened.recoverAuthenticatedPublication(async p=>{
    assert.equal(readFileSync(p.archive,"utf8"),"good");return archivePublicationIdentity(p.archive);
  }),/冲突/);
  assert.equal(readFileSync(x.target,"utf8"),"evil");
  assert.equal(readFileSync(x.staged,"utf8"),"good");assert(existsSync(x.journal));
  assert.throws(()=>reopened.find(digest),/待认证/);
});

test("catalog disk-full failure retains authenticated archive & frozen source for recovery",async t=>{
  const root=workspace(t),x=candidate(root),frozen=join(root,"owned-freeze");
  writeFileSync(frozen,"policy");
  const book=managedStudies(root,{checkpoint(phase){if(phase==="after-archive")throw Object.assign(Error("synthetic disk full"),{code:"ENOSPC"});}});
  assert.throws(()=>book.publishGpu(x.id,receipt,"fixture",x.identity),/disk full/);
  assert(existsSync(x.journal));assert.equal(readFileSync(x.staged,"utf8"),"good");assert(!existsSync(x.target));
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
// Only the durable commit marker may be retried. Other I/O errors and
// concurrent replacements must keep the archive and journal for recovery.
test("Windows publication pins the linked journal on EPERM and never overwrites a changed record", t => {
  const rename = fs.renameSync;
  for (const scenario of ["brief", "busy", "replaced", "disk"] as const) {
    const x = candidate(workspace(t));
    let attempts = 0;
    const code = scenario === "disk" ? "ENOSPC" : "EPERM";
    const failure = Object.assign(new Error("marker blocked"), { code });
    const mock = t.mock.method(fs, "renameSync", (from: fs.PathLike, to: fs.PathLike) => {
      if (to === x.journal) {
        attempts++;
        if (scenario === "replaced" && attempts === 1) {
          rename(x.journal, x.journal + ".saved");
          writeFileSync(x.journal, "other", { flag: "wx" });
        }
        if (scenario !== "brief" || attempts === 1) throw failure;
        assert.equal(statSync(x.journal).nlink, 2);
      }
      return rename(from, to);
    });
    syncBuiltinESMExports();
    try {
      const publish = () => x.book.publishGpu(x.id, receipt, "fixture", x.identity);
      if (scenario === "brief" && process.platform === "win32") {
        publish();
        assert.equal(attempts, 2);
        assert(!existsSync(x.journal));
        assert.equal(x.book.list().entries[0].available, true);
      } else {
        if (scenario === "replaced" && process.platform === "win32")
          assert.throws(publish, /变化/);
        else
          assert.throws(publish, { code });
        assert.equal(attempts, scenario === "busy" && process.platform === "win32" ? 2 : 1);
        assert(existsSync(x.journal));
        if (scenario === "replaced") assert.equal(readFileSync(x.journal, "utf8"), "other");
        assert.equal(readFileSync(x.path, "utf8"), "good");
      }
      assert.equal(readFileSync(x.target, "utf8"), "good");
      assert(!fs.readdirSync(x.book.home).some(name => /\.(link|tmp)$/.test(name)));
    } finally {
      mock.mock.restore();
      syncBuiltinESMExports();
    }
  }
});
