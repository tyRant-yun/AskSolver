import {test,type TestContext} from "node:test";
import assert from "node:assert/strict";
import {existsSync,lstatSync,mkdtempSync,readFileSync,writeFileSync,renameSync,rmSync,symlinkSync,mkdirSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {managedStudies,managedLibraryBytes,receiveStudyUpload} from "../../runtime/analysis/managed-studies.ts";
const digest="a".repeat(64),receipt={mode:"full",manifestSha256:digest,gameId:"b".repeat(64),archiveBytes:4,board:["2c","3d","4h"],nodes:1};
function workspace(t:TestContext){
 const root=mkdtempSync(join(tmpdir(),"policy-xfer-"));t.after(()=>rmSync(root,{recursive:true,force:true}));return root;
}
test("legacy import never replaces dangling target, unknown bytes, or nonregular leaf",t=>{
 const root=workspace(t),book=managedStudies(root),target=join(book.library,digest+".rls"),outside=join(root,"outside.rls"),input=join(book.library,"candidate.pending");
 writeFileSync(input,"good");symlinkSync(outside,target,"file");
 assert.throws(()=>book.publish(input,receipt,"test",digest));
 assert(lstatSync(target).isSymbolicLink());assert(!existsSync(outside));assert.equal(readFileSync(input,"utf8"),"good");
 rmSync(target);writeFileSync(target,"evil");assert.throws(()=>book.publish(input,receipt,"test",digest));assert.equal(readFileSync(target,"utf8"),"evil");
 rmSync(target);mkdirSync(target);assert.throws(()=>book.publish(input,receipt,"test",digest));assert(lstatSync(target).isDirectory());
 assert.equal(book.list().entries.length,0);
});
test("export cannot bypass pending or nonregular registered archive via legacy manage",t=>{
 const root=workspace(t),book=managedStudies(root),input=join(book.library,"candidate.pending"),target=join(book.library,digest+".rls"),outside=join(root,"outside.rls");
 writeFileSync(input,"good");book.publish(input,receipt,"test",digest);
 rmSync(target);writeFileSync(outside,"evil");symlinkSync(outside,target,"file");
 assert.throws(()=>book.manage({action:"export",key:digest}));
 assert.equal(readFileSync(outside,"utf8"),"evil");assert(lstatSync(target).isSymbolicLink());
 rmSync(target);writeFileSync(target,"good");
 writeFileSync(join(book.home,"gpu-publish.json"),JSON.stringify({id:randomUUID(),receipt,title:"test"}));
 assert.throws(()=>book.manage({action:"export",key:digest}));assert.equal(readFileSync(target,"utf8"),"good");
});

test("incomplete or interrupted uploads release their quota without deleting a replacement", async t => {
  const book = managedStudies(workspace(t)), temp = join(book.library, randomUUID() + ".rls");
  const data = Buffer.alloc(4096);
  async function* chunks(abort: boolean, replace = false) {
    yield data;
    if (replace) {
      renameSync(temp, temp + ".moved");
      writeFileSync(temp, "other");
    }
    if (abort) throw Error("disconnected");
  }
  await assert.rejects(receiveStudyUpload(temp, chunks(false), data.length + 1), /不完整/);
  assert.equal(managedLibraryBytes(book.library), 0);
  await assert.rejects(receiveStudyUpload(temp, chunks(true), data.length), /disconnected/);
  assert.equal(managedLibraryBytes(book.library), 0);
  await assert.rejects(receiveStudyUpload(temp, chunks(true, true), data.length), /disconnected/);
  assert.equal(readFileSync(temp, "utf8"), "other");
});
