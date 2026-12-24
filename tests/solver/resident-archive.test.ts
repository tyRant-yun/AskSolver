import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, readFileSync, readdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { managedStudies } from "../../runtime/analysis/managed-studies.ts";
import { archiveReducedPolicy, finishReducedSave, recordReducedIntent, requestedReducedMode } from "../../runtime/engines/resident-archive.ts";

const source={manifestSha256:"a".repeat(64), inputSha256:"b".repeat(64), buildSha256:"d".repeat(64),
  board:["2s","7s","Jh"],pot:200,algorithm:"dcfr",publicNodes:17,gpu:{rounds:2}};
const game="1".repeat(64), hash="c".repeat(64);
function receipt() {
  return {mode:"compact",manifestSha256:hash,gameId:game,nodes:17,archiveBytes:3,
    sourceManifestSha256:source.manifestSha256,maximumError:{strategy:0,normalization:0,evBb:0,eq:0,actionEvBb:0},
    verified:{storageMode:"compact",scope:"complete-tree",gameId:game,board:source.board,
      encoding:"river-positive-simplex/2",source:{...source,rounds:2,nodes:17}}};
}
test("GPU reductions reject wrong mode, wrong frozen source and mismatched geometry before registration",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"asks-reduced-binding-"));
  try {
    const catalog=managedStudies(dir);
    let leases=0, reopened=0;
    const lib={catalog,host:{compact:true as const,python:"",evaluationRoot:""},
      acquire:()=>{leases++;return ()=>{leases--;};},open:async()=>{reopened++;}};
    for(const mismatch of ["mode","source","geometry","board","encoding","bytes","size","scope"]){
      await assert.rejects(()=>archiveReducedPolicy(lib,source,"compact",async(path,cancel)=>{
        assert(existsSync(join(cancel,"..")));
        writeFileSync(path,"rls");
        const r=receipt();
        if(mismatch==="mode")r.mode="standard";
        if(mismatch==="source")r.verified.source.manifestSha256="9".repeat(64);
        if(mismatch==="geometry")r.verified.source.nodes=18;
        if(mismatch==="board")r.verified.board=["2s","8s","Jh"];
        if(mismatch==="encoding")r.verified.encoding="river-positive-simplex/1";
        if(mismatch==="bytes")r.archiveBytes=5;
        if(mismatch==="size")r.nodes=18;
        if(mismatch==="scope")r.verified.scope="complete-subtree";
        return r;
      }));
    }
    assert.equal(leases,0);assert.equal(reopened,0);
    assert.deepEqual(readdirSync(catalog.library),[]);
    assert.deepEqual(catalog.list().entries,[]);
  } finally {rmSync(dir,{recursive:true,force:true});}
});

test("after freeze: publish only the selected encoding, keep RLP, distinguish open failure from encode failure",async()=>{
  for (const mode of ["compact","standard"] as const) {
    const dir=mkdtempSync(join(tmpdir(),"asks-initial-reduction-"));
    try {
      const catalog=managedStudies(dir), key={id:"frozen-fixture",manifest:source.manifestSha256};
      const policy=join(dir,"policy.rlp");
      writeFileSync(policy,"immutable fixture");
      let opens=0, encodes=0,leases=0;
      const lib={catalog,host:{compact:true as const,python:"",evaluationRoot:""},
        acquire:()=>{leases++;return ()=>{leases--;};},
        open:async(digest:string)=>{assert.equal(digest,hash);opens++;if(mode==="standard")throw Error("open");}};
      const call=(fail:boolean)=>finishReducedSave(key,mode,()=>archiveReducedPolicy(lib,source,mode,async(path)=>{
        encodes++;
        if(fail)throw Error("CUDA_EVAL_DISK");
        writeFileSync(path,"rls");
        const data=receipt();
        data.mode=mode;
        data.verified.storageMode=mode;
        data.verified.encoding=mode==="standard"?"river-positive-simplex/1":"river-positive-simplex/2";
        return data;
      }));
      assert.deepEqual(await call(true),{status:"source-retained",source:key,mode,reason:"disk"});
      assert.equal(catalog.list().entries.length,0);
      const result=await call(false);
      if(mode==="standard")assert.deepEqual(result,{status:"registered-open-failed",study:hash,source:key,mode});
      else assert("study" in result && result.study===hash && !("status" in result));
      assert.equal(leases,0);assert.equal(encodes,2);assert.equal(opens,1);
      assert.equal(readFileSync(policy,"utf8"),"immutable fixture");
      const [entry]=catalog.list().entries;
      assert.equal(entry.receipt.mode,mode);
      assert.equal(entry.receipt.sourceManifestSha256,source.manifestSha256);
      assert.equal(typeof entry.receipt.halfCbb,"undefined");
    } finally {rmSync(dir,{recursive:true,force:true});}
  }
});

test("archive preference survives restart and never supplies a mismatched source or triggers training", async()=>{
  const dir=mkdtempSync(join(tmpdir(),"asks-reduced-intent-"));
  try {
    assert.equal(await requestedReducedMode(dir,source.inputSha256),undefined);
    await recordReducedIntent(dir,source.inputSha256,"standard");
    assert.equal(await requestedReducedMode(dir,source.inputSha256),"standard");
    assert.equal(await requestedReducedMode(dir,"1".repeat(64)),undefined);
    await assert.rejects(recordReducedIntent(dir,source.inputSha256,"compact"),/EEXIST/);
    writeFileSync(join(dir,"archive-intent.json"),"{ damaged");
    assert.equal(await requestedReducedMode(dir,source.inputSha256),undefined);
  } finally {rmSync(dir,{recursive:true,force:true});}
});
