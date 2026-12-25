import {test,type TestContext} from "node:test";
import assert from "node:assert/strict";
import {existsSync,lstatSync,mkdtempSync,readFileSync,writeFileSync,rmSync,symlinkSync,mkdirSync,copyFileSync,readdirSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {managedStudies,archivePublicationIdentity} from "../../runtime/analysis/managed-studies.ts";
import {authenticatePolicyImport,authenticateManagedPolicyPublication,canAuthenticateManagedPolicyPublication} from "../../runtime/engines/policy-publication.ts";
import {PolicyArchiveReader} from "../../runtime/engines/policy-archive-reader.ts";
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
const fixture=process.env.POLICY_TRANSFER_FIXTURE,core=process.env.POLICY_TRANSFER_CORE,python=process.env.POLICY_QA_PYTHON;
const actual=!!(fixture&&core&&python);
function publicFixture(){
 const source=join(fixture!,"small-policy-v2.rls");
 const raw=JSON.parse(readFileSync(join(fixture!,"lazy-receipt-v2.json"),"utf8"));
 const host={python:python!,evaluationRoot:core!,compact:true as const,policyWindow:true as const};
 return {source,manifest:raw.manifestSha256 as string,host,original:readFileSync(source)};
}
test("actual complete policy import, verified duplicate and exact independent export",{skip:!actual},async t=>{
 const f=publicFixture(),root=workspace(t),book=managedStudies(root),id=randomUUID(),candidate=join(book.library,id+".rls");
 copyFileSync(f.source,candidate);
 const proof=await authenticatePolicyImport(f.host,candidate,f.manifest);
 assert(canAuthenticateManagedPolicyPublication(f.host,proof.receipt));
 assert.equal(proof.receipt.publicationOrigin,"policy-import/1");assert(!("frozenSource" in proof.receipt));
 const stored=book.publishGpu(id,{...proof.receipt,jobId:id},"public",proof.identity);
 assert.equal(book.list().entries.length,1);assert(!existsSync(candidate));
 const originalRow=book.list().entries[0].receipt;
 const duplicateId=randomUUID(),duplicate=join(book.library,duplicateId+".rls");
 copyFileSync(f.source,duplicate);
 const second=await authenticatePolicyImport(f.host,duplicate,f.manifest);
 book.publishGpu(duplicateId,{...second.receipt,jobId:duplicateId},"duplicate",second.identity);
 assert.deepEqual(book.list().entries[0].receipt,originalRow,"exact duplicate preserves registered provenance");
 const output=await book.exportAuthenticated(f.manifest,p=>authenticateManagedPolicyPublication(f.host,p.archive,p.receipt));
 const exported=join(output.path,"study.rls");
 assert.deepEqual(readFileSync(exported),f.original);
 assert.notDeepEqual(archivePublicationIdentity(exported),archivePublicationIdentity(book.find(f.manifest)!.archive),"export is independent");
 const exportedReceipt=JSON.parse(readFileSync(join(output.path,"receipt.json"),"utf8"));
 assert.equal(exportedReceipt.manifestSha256,stored.manifestSha256);
 const reader=await PolicyArchiveReader.open(f.host,{archive:exported,manifestSha256:f.manifest,label:"public export"});
 try{await reader.verify();}finally{await reader.close();}
 assert.deepEqual(readFileSync(f.source),f.original,"public original retained");
});
test("actual authenticated import recovery binds receipt, no overwrite of unknown target",{skip:!actual},async t=>{
 const f=publicFixture(),root=workspace(t),book=managedStudies(root,{checkpoint:phase=>{if(phase==="after-journal")throw Error("fixture interruption");}}),id=randomUUID(),candidate=join(book.library,id+".rls");
 copyFileSync(f.source,candidate);const proof=await authenticatePolicyImport(f.host,candidate,f.manifest);
 assert.throws(()=>book.publishGpu(id,{...proof.receipt,jobId:id},"public",proof.identity),/fixture interruption/);
 const resumed=managedStudies(root);assert(resumed.pendingPublication());assert(existsSync(candidate));
 await assert.rejects(resumed.recoverAuthenticatedPublication(p=>authenticateManagedPolicyPublication(f.host,p.archive,{...p.receipt,nodes:p.receipt.nodes+1})),/POLICY_PUBLICATION_BINDING/);
 assert(existsSync(candidate));
 const target=join(book.library,f.manifest+".rls"),outside=join(root,"outside.rls");
 symlinkSync(outside,target,"file");
 await assert.rejects(resumed.recoverAuthenticatedPublication(p=>authenticateManagedPolicyPublication(f.host,p.archive,p.receipt)));
 assert(lstatSync(target).isSymbolicLink());assert(!existsSync(outside));assert(existsSync(candidate));
 rmSync(target);
 const done=await resumed.recoverAuthenticatedPublication(p=>authenticateManagedPolicyPublication(f.host,p.archive,p.receipt));
 assert.equal(done?.manifestSha256,f.manifest);assert(!existsSync(candidate));assert.equal(resumed.list().entries.length,1);
 assert.deepEqual(readFileSync(f.source),f.original);
});
test("actual export refuses pending, vanished/symlinked and changed source without completed receipt",{skip:!actual},async t=>{
 const f=publicFixture(),root=workspace(t),book=managedStudies(root),id=randomUUID(),candidate=join(book.library,id+".rls");
 copyFileSync(f.source,candidate);const proof=await authenticatePolicyImport(f.host,candidate,f.manifest);
 book.publishGpu(id,{...proof.receipt,jobId:id},"public",proof.identity);
 const archive=book.find(f.manifest)!.archive,external=join(root,"outside.rls"),journal=join(book.home,"gpu-publish.json");
 writeFileSync(journal,JSON.stringify({id:randomUUID(),receipt:proof.receipt,title:"pending"}));
 await assert.rejects(book.exportAuthenticated(f.manifest,()=>assert.fail("pending export must not authenticate")));
 rmSync(journal);copyFileSync(f.source,external);rmSync(archive);symlinkSync(external,archive,"file");
 await assert.rejects(book.exportAuthenticated(f.manifest,()=>assert.fail("nonregular export must not authenticate")));
 assert.deepEqual(readFileSync(external),f.original);assert(lstatSync(archive).isSymbolicLink());rmSync(archive);copyFileSync(f.source,archive);
 await assert.rejects(book.exportAuthenticated(f.manifest,async p=>{
  const identity=await authenticateManagedPolicyPublication(f.host,p.archive,p.receipt);
  rmSync(archive);writeFileSync(archive,Buffer.alloc(f.original.length,0x41));return identity;
 }));
 assert.equal(readFileSync(archive)[0],0x41,"replacement preserved");
 for(const dir of readdirSync(join(book.home,"exports")))
   assert(!existsSync(join(book.home,"exports",dir,"receipt.json")),"failed copy has no completed receipt");
 assert.deepEqual(readFileSync(f.source),f.original);
});
test("actual export authenticates copied bytes, not matching extent or original manifest",{skip:!actual},async t=>{
 const f=publicFixture(),root=workspace(t),book=managedStudies(root),id=randomUUID(),candidate=join(book.library,id+".rls");
 copyFileSync(f.source,candidate);const proof=await authenticatePolicyImport(f.host,candidate,f.manifest);
 book.publishGpu(id,{...proof.receipt,jobId:id},"public",proof.identity);
 const source=book.find(f.manifest)!.archive;
 await assert.rejects(book.exportAuthenticated(f.manifest,async p=>{
   assert.notEqual(p.archive,source);
   writeFileSync(p.archive,Buffer.alloc(f.original.length,0x42));
   return authenticateManagedPolicyPublication(f.host,p.archive,p.receipt);
 }));
 assert.deepEqual(readFileSync(source),f.original);
 for(const dir of readdirSync(join(book.home,"exports")))assert(!existsSync(join(book.home,"exports",dir,"receipt.json")));
});
