import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ResidentCatalog } from "../../runtime/engines/resident-flop.ts";
import { gpuRequest } from "../../src/modules/analysis/gpu-adapter.ts";
import type { StudyDraft } from "../../src/modules/analysis/study-templates.ts";
import { ResidentTrainingControl } from "../../runtime/engines/resident-training-cancel.ts";

const manifest = "a".repeat(64);
test("GPU replay form keeps admission and training separate, and validates budget before dispatch",()=>{
  const source={id:randomUUID(),manifest} as ResidentCatalog[number];
  const build=(seconds?:number)=>{const result=gpuRequest({} as StudyDraft,source,"4","1024",false,"",37,seconds);assert("id" in result);return result;};
  assert.equal(build().maxSeconds,180);
  assert.equal(build(599).maxSeconds,599);
  assert.equal(build(599).preflightSeconds,37);
  for(const bad of [0,1.5,601,NaN]) assert.throws(()=>build(bad));
});

test("active GPU cancellation is job-scoped and fails closed at the save fence", t=>{
  const directory=mkdtempSync(join(tmpdir(),"gpu-cancel-contract-"));
  t.after(()=>rmSync(directory,{recursive:true,force:true}));
  const job=new ResidentTrainingControl(), id=randomUUID(), marker=join(directory,"cancel");
  job.begin(id,directory);
  assert.equal(job.cancel(id).status,"protected");
  assert.equal(job.cancel(randomUUID()).status,"inactive");
  assert.equal(existsSync(marker),false);
  assert.equal(job.progress(id,{stage:"train",rounds:1,limit:4}).canCancelTraining,true);
  assert.equal(job.cancel(id).status,"requested");
  assert.equal(job.cancel(id).status,"requested");
  assert.equal(existsSync(marker),true);
  assert.equal(job.progress(id,{stage:"save",rounds:4,limit:4}).canCancelTraining,false);
  assert.equal(job.cancel(id).status,"protected");
  job.finish(id);
  assert.equal(job.cancel(id).status,"inactive");
});
