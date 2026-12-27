import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { lockLimitDetail, lockLimitText } from "../../contracts/solver/lock-budget.ts";
import {
  admitLock, lockLimit, lockWorkerFailure, policyReaderMinimum, type LockPlatform,
} from "../../runtime/research/lock-budget.ts";
import { lockProcess } from "../../runtime/research/lock-process.ts";
import { unpackComparison } from "../../runtime/research/paired-wire.ts";
import { pairedReport } from "../../contracts/research-paired-report.ts";
import { verifyPaired } from "../../runtime/research/paired-evidence.ts";

const python=process.env.HYBRID_QA_PYTHON;
const M=2**20;
const none=new AbortController().signal;

test("desktop lock budget is granted once, verified on execution and never debited a second time",async()=>{
  const requests: unknown[]=[];
  const platform:LockPlatform={async run(plan,execute) {
    requests.push(plan);
    assert.equal(plan.kind,"node-lock");
    assert(!("reserveBytes" in plan));
    return await execute(none,{memoryBytes:plan.budget.maxBytes??4*1024*M,cpuThreads:2,track:()=>{}});
  }};
  const base={platform,signal:none,available:()=>{throw Error("double charge");},floor:270*M};
  assert.equal(await admitLock(base,async(_,grant)=>grant.memoryBytes),4*1024*M);
  const peak=3100*M;
  assert.equal(await admitLock({...base,peak,execution:true},async(_,grant)=>grant.memoryBytes),peak);
  assert.deepEqual(requests.map(r=>(r as any).budget),[{minBytes:270*M},{minBytes:peak,maxBytes:peak}]);
  assert.deepEqual(requests.map(r=>(r as any).priority),["normal","background"]);
});

test("publication includes disk space in the same grant and will not start on a partial reservation",async()=>{
  const diskBytes=6*M+233;
  let ran=0,asked=0;
  const offer=(disk:number|undefined):LockPlatform=>({async run(plan,execute){
    assert.deepEqual(plan.budget,{minBytes:410*M,maxBytes:410*M,diskBytes});
    asked++;
    return execute(none,{memoryBytes:410*M,cpuThreads:1,diskBytes:disk});
  }});
  const begin=(disk?:number)=>admitLock({platform:offer(disk),signal:none,available:()=>{throw Error("double debit")},
      floor:270*M,peak:410*M,diskBytes,execution:true},async()=>{ran++;});
  for(const bad of [undefined,diskBytes-1,NaN])await assert.rejects(begin(bad),{code:"RESOURCE_LIMIT"});
  await begin(diskBytes);
  assert.deepEqual([asked,ran],[4,1]);
});

test("low capacity, unavailable samples and cancellation never enter the worker",async()=>{
  const base={signal:none,available:()=>5*1024*M,floor:270*M};
  let calls=0;
  const start=async()=>{calls++;};
  await assert.rejects(admitLock({...base,available:()=>NaN},start),{code:"RESOURCE_LIMIT",limitDetail:{stage:"host-sample",unit:"unknown",required:null,limit:null}});
  await assert.rejects(admitLock({...base,peak:660*M,available:()=>1024*M},start),{code:"RESOURCE_LIMIT"});
  await assert.rejects(admitLock({...base,signal:AbortSignal.abort()},start),{name:"AbortError"});
  const fail=(resource:string,available:number):LockPlatform=>({async run(){
    throw Object.assign(Error("should not reach UI"),{code:"RESOURCE_LIMIT",resource,required:600*M,available});
  }});
  for(const reason of ["ram","commit","process-commit","job-commit","reservation","ceiling","sample"]){
    await assert.rejects(admitLock({...base,platform:fail(reason,0)},start),(e:any)=>{
      assert.equal(e.limitDetail.stage,reason==="sample"?"host-sample":reason);
      if(reason==="sample")assert(!e.message.includes("0"));
      return !e.message.includes("should not");
    });
  }
  await assert.rejects(admitLock({...base,platform:{async run(){throw Object.assign(Error("private"),{code:"STORAGE_SAMPLE_FAILED"});}}},start),
    {code:"RESOURCE_LIMIT",limitDetail:{stage:"disk-sample",unit:"unknown",required:null,limit:null}});
  assert.equal(calls,0);
  assert.equal(await admitLock(base,async(_,g)=>g.memoryBytes),5*1024*M-768*M);
});

test("stdin/out byte guards, a cancelled real worker and a stalled worker always release their child", {skip: !python}, async t=>{
  let pids: number[]=[];
  const grant={memoryBytes:512*M,cpuThreads:1,track(pid?:number){assert(pid);pids.push(pid);}};
  const worker=(program:string,signal=none,body="")=>lockProcess(python!,[program],body,signal,grant,false);
  assert.throws(()=>worker("pass",none,"宽".repeat(50000)),(e:any)=>e.limitDetail.stage==="request");
  assert.equal(pids.length,0);
  await assert.rejects(worker("print('牌'*360000)"),(e:any)=>e.limitDetail.stage==="output" && e.limitDetail.required>M);
  const controller=new AbortController();
  const pending=worker("import time; time.sleep(5)", controller.signal);
  controller.abort();
  await assert.rejects(pending,{name:"AbortError"});
  t.mock.timers.enable({apis:["setTimeout"]});
  const stalled=worker("import time; time.sleep(5)");
  t.mock.timers.tick(30_000);
  await assert.rejects(stalled,(e:any)=>e.limitDetail.stage==="deadline" && e.limitDetail.limit===30_000);
  t.mock.timers.reset();
  assert.equal(pids.length,3);
  for(const pid of pids) assert.throws(()=>process.kill(pid,0),{code:"ESRCH"});
});

test("a numeric limit is only exposed with a compatible unit and no private text",()=>{
  const d={stage:"reader-template",unit:"bytes",required:2602*M,limit:2048*M,partial:true};
  assert(lockLimitDetail.safeParse(d).success);
  for(const invalid of [{...d,stage:"report",path:"s"},{...d,required:4},{...d,unit:"work"},{...d,required:Infinity}])
    assert(!lockLimitDetail.safeParse(invalid).success);
  const error=lockWorkerFailure({error:"private file",code:"RESOURCE_LIMIT",limitDetail:d});
  assert.equal(error.code,"RESOURCE_LIMIT");
  assert.match(error.message,/模板/);
  assert.doesNotMatch(error.message,/轮数|private/);
  assert.match(lockLimitText(lockLimitDetail.parse(d),true),/at least/);
  const paired=lockLimit("paired-work",501,500);
  assert.match(paired.message,/观察根.*减少情景.*仅双方重求可减少轮数.*收敛目标/);
  assert.match(lockLimitText(paired.limitDetail!,true),/scan fewer scenarios.*Only a two-sided solve.*target/);
  assert.doesNotMatch(lockWorkerFailure({code:"RESOURCE_LIMIT",error:"private file"}).message,/private|轮数/);
});

const sample=process.env.LOCK_WIDE_FIXTURE;
test("same wide source and every report row survive exact tuple transport",{skip:!sample},()=>{
  const read=(file:string)=>JSON.parse(readFileSync(join(sample!,file),"utf8"));
  const expected=read("candidate2-solve-paired.json").result;
  const raw=read("wire-solve-paired.json");
  const plan=read("cases.json").paired;
  assert.equal(raw.rowEncoding,"node-lock-rows/1");
  const got=pairedReport.parse(unpackComparison(raw));
  assert.deepEqual(got.nodes,expected.nodes);
  assert.equal(got.deltaBb,expected.deltaBb);
  verifyPaired(plan,got,got);
  assert.equal(policyReaderMinimum(join(sample!,"policy.rls")),256*M+16*350078);
  assert.throws(()=>unpackComparison({...raw,rowEncoding:"future/9"}));
  raw.result.nodes[0].locked.rows[0][0].pop();
  assert.throws(()=>unpackComparison(raw));
});
