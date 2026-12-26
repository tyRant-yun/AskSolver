import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { desktopComputeJobs } from "../../runtime/desktop-compute-jobs.ts";
import { computeJobsReply } from "../../contracts/compute-jobs.ts";

test("server-owned jobs survive UI reattachment; only a new runtime invalidates in-flight ownership",()=>{
  const dir=mkdtempSync(join(tmpdir(),"asksolver-compute-"));
  let now=1000;
  const clock=()=>now;
  const a=randomUUID(),b=randomUUID(),c=randomUUID();
  try{
    const jobs=desktopComputeJobs(dir,clock);
    const seed={engine:"cpu" as const,storage:"compact" as const,inputSha256:"a".repeat(64),board:["2c","3d","4h"],pot:500,stack:10000};
    jobs.start({...seed,id:a},"planning",1000);
    now+=1500;jobs.progress(a,{phase:"running",rounds:12,limit:1000,canCancel:true});
    jobs.start({...seed,id:b,engine:"gpu",storage:"full"},"preflight",100);
    now+=1000;jobs.progress(b,{phase:"train",rounds:5,limit:100,canCancel:true});
    jobs.progress(b,{cancelRequested:true,canCancel:false});
    assert.equal(jobs.get(a)?.cancelRequested,false);
    assert.equal(jobs.get(b)?.cancelRequested,true);
    jobs.finish(a,{status:"saved",output:{kind:"study",key:"b".repeat(64)}});
    jobs.progress(a,{phase:"running",rounds:100});
    assert.equal(jobs.get(a)?.status,"saved");
    assert.equal(jobs.get(a)?.output?.kind,"study");
    assert.equal(jobs.list()[0].id,b);
    assert.equal(computeJobsReply.safeParse({jobs:jobs.list()}).success,true);
    now+=1000;
    const reboot=desktopComputeJobs(dir,clock);
    assert.equal(reboot.get(b)?.status,"interrupted");
    assert.equal(reboot.get(b)?.canCancel,false);
    assert.equal(reboot.get(a)?.status,"saved");
    assert.equal(reboot.get(a)?.output?.kind,"study");
    reboot.start({...seed,id:c},"planning",10);
    reboot.finish(c,{status:"cancelled",reason:"cancelled"});
    assert.equal(reboot.get(c)?.status,"cancelled");
    assert.equal(reboot.get(b)?.status,"interrupted");
    assert.equal(desktopComputeJobs(dir,clock).get(c)?.status,"cancelled");
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test("only the matching retained GPU policy job can acknowledge a recovered Study after restart", t => {
  const root = mkdtempSync(join(tmpdir(), "asksolver-recovery-"));
  t.after(() => rmSync(root, {recursive:true, force:true}));
  const seed = { engine:"gpu", storage:"policy", inputSha256:"a".repeat(64) } as const;
  const reason = "CUDA_NATIVE_SOURCE_RETAINED";
  const jobs = desktopComputeJobs(root);
  const ack = {
    status:"saved", reason:undefined, recoveredInputSha256:seed.inputSha256,
    output:{kind:"study", key:"b".repeat(64)},
  } as const;
  const id = randomUUID();
  jobs.start({...seed, id}, "train", 4);
  jobs.finish(id, ack);
  assert.equal(jobs.get(id)?.status, "running");
  jobs.finish(id, {status:"recovery", reason});
  for (const other of [
    {...seed, engine:"cpu"}, {...seed, storage:"full"}, {...seed, inputSha256:"c".repeat(64)},
  ] as const) {
    const otherId = randomUUID();
    jobs.start({...other,id:otherId}, "train", 4);
    jobs.finish(otherId, {status:"recovery", reason});
    jobs.finish(otherId, ack);
    assert.equal(jobs.get(otherId)?.status, "recovery");
  }
  const resumed = desktopComputeJobs(root);
  resumed.finish(id, {status:"saved", output:ack.output});
  resumed.finish(id, {...ack, recoveredInputSha256:"f".repeat(64)});
  resumed.finish(id, {...ack, output:{kind:"study",key:"invalid"}});
  assert.equal(resumed.get(id)?.status, "recovery");
  assert.equal(resumed.get(id)?.reason, reason);
  resumed.finish(id, ack);
  resumed.finish(id, {status:"failed", reason:"late completion"});
  const saved = desktopComputeJobs(root).get(id);
  assert.equal(saved?.status, "saved");
  assert.deepEqual(saved.output, ack.output);
  assert.equal(saved.reason, undefined);
  assert(!("recoveredInputSha256" in saved));
});
