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
