import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, readdirSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { managedStudies } from "../../runtime/analysis/managed-studies.ts";

const digest = "a".repeat(64);
const receipt = { manifestSha256: digest, gameId: "b".repeat(64), mode: "full", board: ["2c","3d","4h"], archiveBytes: 4, nodes: 17 };
function workspace(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "study-storage-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
test("a verified same-digest re-import repairs a same-size damaged original without deleting the old bytes", t => {
  const root = workspace(t);
  const book = managedStudies(root);
  const first = join(book.library, "first.pending");
  writeFileSync(first, "good");
  book.publish(first, receipt, "study");
  const target = join(book.library, digest + ".rls");
  writeFileSync(target, "bad!");
  const candidate = join(book.library, "repair.pending");
  writeFileSync(candidate, "good");
  // The upstream archive reader authenticated these bytes before handing them over.
  book.publish(candidate, receipt, "repair", digest);
  assert.equal(readFileSync(target, "utf8"), "good");
  const quarantine = join(book.home, "quarantine");
  const files = readdirSync(quarantine);
  assert.equal(files.length, 1);
  assert.equal(readFileSync(join(quarantine, files[0]), "utf8"), "bad!");
  assert.equal(book.list().entries.length, 1);
  assert.equal(book.list().entries[0].title, "study");
  const duplicate = join(book.library, "duplicate.pending");
  writeFileSync(duplicate, "good");
  book.publish(duplicate, receipt, "duplicate", digest);
  assert.equal(readdirSync(quarantine).length, 1, "byte-identical duplicate does not quarantine");
});
test("unrecoverable publication does not clear a journal simply because the catalog contains the digest", t => {
  const root = workspace(t);
  let book = managedStudies(root);
  const first = join(book.library, "first.pending");
  writeFileSync(first,"good");
  book.publish(first, receipt, "study");
  rmSync(join(book.library,digest+".rls"));
  const journal = join(book.home,"gpu-publish.json");
  writeFileSync(journal,JSON.stringify({id:randomUUID(),receipt,title:"study"}));
  book = managedStudies(root);
  assert(existsSync(journal));
  assert.equal(book.list().entries[0].available,false);
  assert.throws(() => book.ensureWritable(), /恢复/);
  assert(existsSync(journal), "preserve an unrecoverable journal");
});

import { residentApi } from "../../runtime/engines/resident-flop.ts";
import { mainlineWorkerSource } from "../../contracts/solver/resident-worker-pin.ts";

test("unresolved journal blocks GPU Direct Full admission before worker verification or training", async t => {
  const root = workspace(t), book = managedStudies(root), owner = randomUUID();
  const journal = join(book.home,"gpu-publish.json");
  writeFileSync(journal,JSON.stringify({id:owner,receipt,title:"study"}));
  assert(book.ownsPublication(owner));
  assert(!book.ownsPublication(randomUUID()));
  const api = residentApi({
    python: join(root, "missing-python.exe"),
    worker: join(root, "missing", "worker.py"),
    buildSha256: "c".repeat(64),
    sourceCommit: mainlineWorkerSource,
  },root, undefined,{
    catalog:book,
    host:{python:"",evaluationRoot:"",compact:true},
    acquire:()=>assert.fail("new writer must not acquire"),
    open:()=>assert.fail("new writer must not publish"),
  });
  t.after(()=>api.close());
  const menu = { bet:"33%,75%",raise:"@1:60%" };
  const request = {
    profile:"resident-flop-dcfr/1",minBetCbb:100,vramCapBytes:1024**3,
    input:{caseId:"fixture",schemaVersion:8,board:["8h","7d","2c"],
      pot:2000,stack:9000,ranges:[{KdAc:.25,"3d4d":1},{AhJs:1,"5c6c":.3}],
      streetMenus:{flop:[menu,menu],turn:[menu,menu],river:[menu,menu]},
      limits:{maxIterations:4,maxMemoryBytes:2*1024**3,maxSeconds:60,targetExploitability:0},locks:[]},
  };
  for (const op of ["plan","solve"])
    await assert.rejects(api({op,directFull:true,request}), /CUDA_LIBRARY_RECOVERY/);
  assert(existsSync(journal));
  assert(!existsSync(join(root,"resident-flop-v1")), "no admitted GPU job");
});
