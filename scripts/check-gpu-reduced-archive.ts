// No training: exercise the resident archive command and cold product reader on a
// previously authenticated, small policy fixture. Refuse large inputs in this gate.
import assert from "node:assert/strict";
import { readFileSync, statSync, mkdtempSync, mkdirSync, copyFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomUUID, createHash } from "node:crypto";
import { residentApi } from "../runtime/engines/resident-flop.ts";
import { managedStudies } from "../runtime/analysis/managed-studies.ts";
import { StudyStream } from "../runtime/engines/study-stream.ts";
import { studyNode, studyChance, studyRange } from "../contracts/solver/offline-study.ts";
import { z } from "zod";

const [fixture, gpuRoot, studyRoot, python] = process.argv.slice(2).map(s=>resolve(s));
if (!python) throw Error("arguments: public-tiny-fixture staged-gpu staged-study-runtime python.exe");
const json=(path:string)=>JSON.parse(readFileSync(path,"utf8"));
const orig=join(fixture,"failure.recovery.rlp");
assert(statSync(orig).size < 3*1024*1024);
const r=json(join(fixture,"recovery-open-receipt.json"));
assert.equal(r.archiveVerified,true);
assert(r.publicNodes>0 && r.publicNodes<250000);
const work=mkdtempSync(join(tmpdir(),"asks-reduced-smoke-")), id=randomUUID();
const archiveDir=join(work,"resident-flop-v1",id);
const hash=(path:string)=>createHash("sha256").update(readFileSync(path)).digest("hex");
const host = {python,evaluationRoot:studyRoot,compact:true as const};
const cat=managedStudies(work);
const info=json(join(gpuRoot,"resident-manifest.json"));
const api=residentApi({python,evaluationRoot:studyRoot,worker:join(gpuRoot,"cuda/worker/worker.py"),
  sourceCommit:info.sourceCommit,buildSha256:info.buildSha256},work,undefined,{
  catalog:cat,host,acquire:()=>()=>{},open:async key=>{assert(cat.find(key));}
});
try {
  mkdirSync(archiveDir,{recursive:true});
  for (const [from,to] of [["failure.recovery.rlp","policy.rlp"],["input.json","frozen.json"],
    ["recovery-open-receipt.json","receipt.json"]]) copyFileSync(join(fixture,from),join(archiveDir,to));
  const sourceHash=hash(orig);
  for(const storageMode of ["compact","standard"] as const) {
    const result=z.object({study:z.string(),mode:z.string(),archiveBytes:z.number(),maximumError:z.record(z.string(),z.number())}).parse(
      await api({op:"archive",manifest:r.manifestSha256,id,storageMode}));
    assert.equal(result.mode,storageMode);
    const entry=managedStudies(work).find(result.study)!; // cold catalogue, no in-memory source
    const reader=new StudyStream(host,{archive:entry.archive,manifestSha256:entry.digest,label:entry.label});
    try {
      let path:(string|number)[]=[];
      const streets=[];
      for(let step=0;step<16;step++) {
        const node=await reader.request(studyNode,{op:"node",path});
        if(node.kind==="chance") {
          const next=await reader.request(studyChance,{op:"chance",path});
          path=[...path,next.cards.find(c=>(c.probability??0)>0)!.card];
        } else {
          assert.equal(node.kind,"decision");
          assert(node.ev.every(Number.isFinite)&&node.eq.every(Number.isFinite));
          if(streets.at(-1)?.street!==node.board.length) {
            const range=await reader.request(studyRange,{op:"range",path,seat:node.actor!});
            assert(range.rows.some(h=>h.jointMass>0&&Number.isFinite(h.ev)&&Number.isFinite(h.eq)
              &&h.actionEv?.length===node.actions.length));
            streets.push({street:node.board.length,ev:node.ev,eq:node.eq,rows:range.rows.length});
          }
          if(node.board.length===5)break;
          const action=node.actions.indexOf("check"); assert(action>=0);
          path=[...path,action];
        }
      }
      assert.deepEqual(streets.map(n=>n.street),[3,4,5]);
      assert.equal(hash(join(archiveDir,"policy.rlp")),sourceHash);
      assert(!existsSync(join(archiveDir,"values.rls"))); // no shadow Full
      console.log(JSON.stringify({storageMode,sourceBytes:statSync(orig).size,nodes:r.publicNodes,
        readerCommit:info.sourceCommit,...result,streets}));
    } finally {await reader.close();}
  }
} finally {
  await api.close();
  rmSync(work,{recursive:true,force:true});
}
