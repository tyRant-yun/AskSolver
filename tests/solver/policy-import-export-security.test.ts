import {test,type TestContext} from "node:test";
import assert from "node:assert/strict";
import {existsSync,lstatSync,mkdtempSync,readFileSync,writeFileSync,rmSync,symlinkSync,copyFileSync,readdirSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {Duplex} from "node:stream";
import {DesktopPlatform} from "../../runtime/desktop-platform.ts";
import {managedStudies,archivePublicationIdentity} from "../../runtime/analysis/managed-studies.ts";
import {authenticatePolicyImport,authenticateManagedPolicyPublication,canAuthenticateManagedPolicyPublication,exportManagedPolicy} from "../../runtime/engines/policy-publication.ts";
import {PolicyArchiveReader} from "../../runtime/engines/policy-archive-reader.ts";
function workspace(t:TestContext){
 const root=mkdtempSync(join(tmpdir(),"policy-xfer-"));t.after(()=>rmSync(root,{recursive:true,force:true}));return root;
}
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
 const platform=new DesktopPlatform(),events:string[]=[];
 t.after(()=>platform.close());
 assert(platform.attach(new Duplex({
  read(){},
  write(data,_encoding,done){
   const r=JSON.parse(data);
   events.push(r.op);
   if(r.op==="submit"){
    assert.equal(r.kind,"verify");
    assert.equal(r.interruptible,true);
    assert(r.budget.diskBytes>f.original.length);
    assert.deepEqual(readdirSync(join(book.home,"exports")),[]);
    this.push(JSON.stringify({action:"start",id:r.id,grant:{
     cpuThreads:1,memoryBytes:r.budget.minBytes,diskBytes:r.budget.diskBytes,
    }})+"\n");
   }
   if(r.op==="track")assert(r.pid>0);
   if(r.op==="finish")assert.equal(r.status,"succeeded");
   done();
  },
 })));
 const output=await exportManagedPolicy(book,f.manifest,f.host,platform);
 assert.deepEqual(events,["submit","track","finish"]);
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
