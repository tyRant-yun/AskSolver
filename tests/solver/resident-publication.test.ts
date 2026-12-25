import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { residentApi, retainResidentCandidate, finishResidentPublication, requiresPortableStudy, canReadPolicy } from "../../runtime/engines/resident-flop.ts";
import { mainlineWorkerSource } from "../../contracts/solver/resident-worker-pin.ts";

function fixture(t: TestContext){
  const root=mkdtempSync(join(tmpdir(),"resident-candidate-"));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const id=randomUUID(), dir=join(root,"resident-flop-v1",id);
  mkdirSync(dir,{recursive:true});
  const menu={bet:"33%,75%",raise:"60%"};
  const wire=JSON.stringify({format:"riverline-resident-flop/1",board:["8h","7d","2c"],pot:2000,stack:9000,minBet:100,
    ranges:[{KdAc:.25,"3d4d":1},{AhJs:1,"5c6c":.3}],streetMenus:{flop:[menu,menu],turn:[menu,menu],river:[menu,menu]}});
  const hash=(value:string|Buffer)=>createHash("sha256").update(value).digest("hex");
  const manifest="a".repeat(64), build="b".repeat(64);
  const receipt={manifestSha256:manifest,buildSha256:build,inputSha256:hash(wire),limitBytes:1024**3,estimatedGpuBufferBytes:512,
    runtimeMarginBytes:384*1024**2,reserveBytes:512*1024**2,publicNodes:17,fp32TableBytes:32,
    device:{uuid:"fixture",cudaFreeBytes:1024**3,nvmlFreeBytes:1024**3},algorithm:"alternating-cfr-plus-linear-f32/1",
    contextVerified:true,quality:"not-evaluated",stopReason:"iteration-limit",policyValidated:true,archiveVerified:false,
    gpu:{nodes:17,rounds:4,owned:32,state_bytes:32,bb_ev:0,sb_ev:0,half_pct:1},
    memory:{resident_samples:3,local_peak:32,local_floor:32,nonlocal_peak:0,nonlocal_base:0}};
  writeFileSync(join(dir,"frozen.json"),wire);
  writeFileSync(join(dir,"policy.rlp"),"not a real RLP: publication test fixture");
  const api=residentApi({python:join(root,"missing.exe"),worker:join(root,"missing","worker.py"),buildSha256:build,sourceCommit:mainlineWorkerSource},root);
  t.after(()=>api.close());
  return {api,dir,id,manifest,receipt,hash,wire};
}
test("a saved RLP awaiting first-reader verification remains discoverable but not published",async t=>{
  const {api,dir,id,manifest,receipt}=fixture(t);
  writeFileSync(join(dir,"pending-receipt.json"),JSON.stringify(receipt));
  const result=await api({op:"catalog"}) as { id:string;manifest:string;pending?:boolean }[];
  assert.deepEqual(result.map(({id,manifest,pending})=>({id,manifest,pending})),[{id,manifest,pending:true}]);
  assert(!existsSync(join(dir,"receipt.json")));
  assert(existsSync(join(dir,"policy.rlp")));
  // Real API must not execute its trusted worker in this fixture.
});

test("reader failure preserves the exact strategy candidate and retry publishes only after identity verification",async t=>{
  const {api,dir,manifest,receipt}=fixture(t);
  const archive=join(dir,"policy.rlp"), candidate=readFileSync(archive);
  await retainResidentCandidate(dir,receipt);
  assert.equal((await api({op:"catalog"}) as any[])[0].pending,true);
  await assert.rejects(finishResidentPublication(dir,manifest,async()=>{throw Error("offline reader unavailable")}),/offline reader/);
  assert(existsSync(join(dir,"pending-receipt.json")));
  assert(!existsSync(join(dir,"receipt.json")));
  assert.deepEqual(readFileSync(archive),candidate);
  await assert.rejects(finishResidentPublication(dir,manifest,async()=>({...receipt,inputSha256:"c".repeat(64)})),/CUDA_REOPEN_FAILED/);
  assert(!existsSync(join(dir,"receipt.json")));
  await assert.rejects(finishResidentPublication(dir,"c".repeat(64),async()=>{assert.fail("reader invoked for invalid manifest")}),/CUDA_REOPEN_FAILED/);
  const result=await finishResidentPublication(dir,manifest,async(path,key)=>{
    assert.equal(path,archive); assert.equal(key,manifest); return receipt;
  });
  assert.equal(result.manifestSha256,manifest);
  assert.deepEqual(readFileSync(archive),candidate);
  assert(!existsSync(join(dir,"pending-receipt.json")));
  assert.equal((await api({op:"catalog"}) as any[])[0].pending,false);
  await assert.rejects(retainResidentCandidate(dir,receipt),/CUDA_REOPEN_FAILED/);
});
test("wrong frozen input and missing strategy cannot masquerade as a recoverable published result",async t=>{
  const {api,dir,manifest,receipt}=fixture(t);
  await retainResidentCandidate(dir,receipt);
  writeFileSync(join(dir,"frozen.json"),"tampered");
  await assert.rejects(finishResidentPublication(dir,manifest,async()=>{assert.fail("unbound reader invoked")}),/CUDA_REOPEN_FAILED/);
  assert.deepEqual(await api({op:"catalog"}),[]);
  assert(!existsSync(join(dir,"receipt.json")));
  assert(existsSync(join(dir,"pending-receipt.json")));
});

test("raw-policy portability respects exact previous released producer identities without changing them",()=>{
  for(const build of [
    "02cbc243ff98b1346e142af1f9a30498a7d3742e7ec8cdeacfc87aa05b4fd704",
    "6a7b227fa30a09efe918f61d1e2779ced320ded27ec9a8e4b1ba4450c172d9af",
    "80ac460b47822cf00ba2d0d97e1baa1144abef57dd0f21440b84b772efaacf0a",
    "2a506c0a116013704933e76128f342e8c5b43d6488c0ebeaa7d64e2a2af8c949"
  ])assert.equal(requiresPortableStudy(build),false);
  assert.equal(requiresPortableStudy("62dc6f47c56c423a24356700e0a183078fed2b3ebf077fb69eca986a9e05ed9d"),true);
  assert.equal(requiresPortableStudy("e".repeat(64)),true);
});

test("mainline keeps signed v0.3.4 recovery files readable without whitelisting arbitrary workers",()=>{
  const producer="6fec2f35a5dfef6342f5c44f45c8b8a1a3dc61e0c4245c1a525e81de88003068";
  const ro={buildSha256:"a".repeat(64),sourceCommit:mainlineWorkerSource};
  assert(canReadPolicy(ro,producer));
  assert(!canReadPolicy(ro,"f".repeat(64)));
  assert(!canReadPolicy({buildSha256:ro.buildSha256},producer));
});


test("new pinned mainline reads exact signed 0.3.7 GPU RLP producer only",()=>{
  const producer="b5d5a459ca0b4deaf1f50a967b0ab5ef3f8e05fc0a3ce85152b45fb21dd16ae4";
  const ro={buildSha256:"a".repeat(64),sourceCommit:mainlineWorkerSource};
  assert(canReadPolicy(ro,producer));
  assert(!canReadPolicy(ro,producer.slice(0,-1)+"5"));
  assert(!canReadPolicy({buildSha256:ro.buildSha256},producer));
});
