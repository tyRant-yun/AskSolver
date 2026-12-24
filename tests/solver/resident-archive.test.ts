import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { managedStudies } from "../../runtime/analysis/managed-studies.ts";
import { archiveReducedPolicy } from "../../runtime/engines/resident-archive.ts";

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
