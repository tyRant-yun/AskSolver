import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, existsSync, readFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID,createHash } from "node:crypto";
import { dcfr } from "../../runtime/engines/resident-adapter.ts";
import { gpuResourcesFit } from "../../contracts/solver/gpu-preflight.ts";
import { fullResources, verifyDirect } from "../../runtime/engines/resident-full.ts";
import { fullWatchdog,recordFullRecovery,loadFullRecovery,recoveryArchive } from "../../runtime/engines/resident-recovery.ts";
import { archivePublicationIdentity, cap, managedStudies } from "../../runtime/analysis/managed-studies.ts";

const digest = "a".repeat(64);
const fixture = () => {
  const quality = {
    method: "physical-fp64/1",
    evBb: [0.1, -0.1],
    brBb: [0.11, -0.09],
    nashConvBb: 0.02,
    halfPct: 0.5,
  };
  const phase = {
    samples: 2,
    owned: 100,
    localFloor: 104,
    localPeak: 120,
    nonlocalPeak: 3,
  };
  return {
    fullPlan: { archiveBytes: 4, reserveBytes: 1, taskBytes: 1 },
    hostAvailable: { ram: 4, commit: 4 },
    inputSha256: digest,
    buildSha256: digest,
    manifestSha256: digest,
    encoderSha256: digest,
    publicNodes: 17,
    algorithm: dcfr,
    quality,
    policyExport: "gpu-direct-full/1",
    archiveVerified: false,
    residency: {
      training: phase,
      export: { ...phase, owned: 50, localFloor: 54, localPeak: 59 },
    },
    gpu: {
      owned: 100,
      rounds: 10,
      bb_ev: 0.1,
      sb_ev: -0.1,
      bb_br: 0.11,
      sb_br: -0.09,
    },
    memory: {
      local_peak: 120,
      local_floor: 54,
      nonlocal_base: 3,
      resident_samples: 4,
    },
    study: {
      pipeline: "gpu-direct-full/1",
      mode: "full",
      manifestSha256: digest,
      gameId: digest,
      nodes: 17,
      archiveBytes: 4,
      encoderSha256: digest,
      quality,
      workers: 1,
      archiveVerified: false,
      gpuMaxDeltaBb: 0,
    },
  };
};
test("Direct Full checks each GPU allocation independently and binds physical quality", () => {
  const r = fixture();
  assert.equal(verifyDirect(r, 0.5).quality.halfPct, 0.5);
  assert.throws(() => verifyDirect(r, 0.49));
  for (const phase of ["training", "export"] as const) {
    const bad = fixture();
    bad.residency[phase].localFloor = bad.residency[phase].owned - 1;
    assert.throws(() => verifyDirect(bad, 0.5));
  }
  assert.throws(() =>
    verifyDirect({ ...r, gpu: { ...r.gpu, sb_br: 0 } }, undefined),
  );
  assert.throws(() =>
    verifyDirect(
      { ...r, study: { ...r.study, manifestSha256: "b".repeat(64) } },
      0.5,
    ),
  );
});
test("GPU catalog recovers authenticated interrupted publication before and after rename exactly once", async (t) => {
  const temp = mkdtempSync(join(tmpdir(), "full-library-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  for (const renamed of [false, true]) {
    const root = join(temp, String(renamed));
    const { home, library } = managedStudies(root);
    const id = randomUUID(),
      receipt = { ...fixture().study, board: ["Jd", "Td", "9h"] };
    const archived=join(library,(renamed?digest:id)+".rls");
    writeFileSync(archived,"data");
    writeFileSync(
      join(home, "gpu-publish.json"),
      JSON.stringify({ id, receipt, title:"GPU", identity:archivePublicationIdentity(archived) }),
    );
    const reopened=managedStudies(root);
    assert.throws(()=>reopened.ensureWritable(),/恢复/);
    await reopened.recoverAuthenticatedPublication(async p=>{
      assert.equal(readFileSync(p.archive,"utf8"),"data");return archivePublicationIdentity(p.archive);
    });
    assert.equal(reopened.list().entries[0].available,true);
    assert.equal(managedStudies(root).list().entries.length, 1);
    assert(!existsSync(join(home, "gpu-publish.json")));
  }
});

test("Full preflight keeps every resource and identifies a byte over any limit", (t) => {
  const temp = mkdtempSync(join(tmpdir(), "full-resource-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const { library } = managedStudies(temp);
  writeFileSync(join(library, "example.rls"), Buffer.alloc(12));
  const resources = [
    { kind: "vram" as const, requiredBytes: 512, availableBytes: 512 },
    ...fullResources({ archiveBytes: 64, taskBytes: 8, reserveBytes: 16 }, 24, library),
  ];
  assert.deepEqual(resources.map(row => row.kind), ["vram", "commit", "encoding", "disk", "library"]);
  assert.deepEqual(resources[1], { kind: "commit", requiredBytes: 24, availableBytes: 24 });
  assert.equal(resources[2].requiredBytes, 8);
  assert.equal(resources[3].requiredBytes, 64);
  assert.equal(resources[4].availableBytes, cap - 12);
  assert.equal(gpuResourcesFit(resources), true);
  for (const row of resources) {
    const blocked = resources.map(resource => resource.kind === row.kind
      ? { ...resource, requiredBytes: resource.availableBytes + 1 } : resource);
    assert.equal(gpuResourcesFit(blocked), false, row.kind);
    assert.deepEqual(blocked.filter(resource => !gpuResourcesFit([resource])).map(resource => resource.kind), [row.kind]);
  }
});

test("a physically valid Full at the iteration limit records its missed target without pretending convergence",()=>{
  const r=fixture();
  const next={...r,qualityTargetMet:false,study:{...r.study,qualityTargetMet:false}};
  assert.equal(verifyDirect(next,0.49).qualityTargetMet,false);
  assert.throws(()=>verifyDirect({...next,qualityTargetMet:true},0.49));
});

test("Direct Full gives export and recovery their own time budget",()=>{
  assert.equal(fullWatchdog(30),1245);
  assert.equal(fullWatchdog(3600),4815);
});
test("retained Full candidate is bound to its own job, and recovery retries the same bytes",async t=>{
  const root=mkdtempSync(join(tmpdir(),"direct-retained-"));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const library=join(root,"library");mkdirSync(library);
  const id=randomUUID(),dir=join(root,id),name="."+id+"."+"a".repeat(32)+".candidate.rls";
  const wire=Buffer.from("frozen game"),c={id,inputSha256:createHash("sha256").update(wire).digest("hex"),
    buildSha256:digest,nodes:17,limit:10,cap:1024,target:0.49,pot:200,stack:500,
    board:["Jd","Td","9h"],counts:[3,4],encoderSha256:digest,trainingLayout:{}};
  const archivePath=join(library,name);writeFileSync(archivePath,"data");
  const failure={protocol:"riverline-cuda-worker/1",ok:false,phase:"save",code:"save-io",
    recovery:{kind:"verified-full",manifestSha256:digest,archivePath,archiveBytes:4,
      contextVerified:true,archiveByteVerified:true,archiveSemanticVerified:false,
      quality:fixture().quality,qualityTargetMet:false}};
  for(const recovery of [
    {...failure.recovery,archivePath:join(root,name)},
    {...failure.recovery,archivePath:join(library,"."+randomUUID()+"."+"a".repeat(32)+".candidate.rls")},
    {...failure.recovery,qualityTargetMet:true},
    {...failure.recovery,contextVerified:false},
  ])await assert.rejects(recordFullRecovery(dir,library,c,wire,{...failure,recovery}),/CUDA_RECOVERY_INVALID/);
  assert(!existsSync(dir));
  const result=await recordFullRecovery(dir,library,c,wire,failure);
  assert.deepEqual(await loadFullRecovery(dir),result);
  const destination=await recoveryArchive(dir,library,result);
  assert.equal(destination,join(library,id+".rls"));
  assert.equal(readFileSync(destination,"utf8"),"data");
  assert(!existsSync(archivePath));
  assert.equal(await recoveryArchive(dir,library,result),destination);
  writeFileSync(join(dir,"frozen.json"),"tampered");
  await assert.rejects(loadFullRecovery(dir),/CUDA_RECOVERY_INVALID/);
});
test("quarantined Full remains inaccessible and frozen policy is never a Full study",async t=>{
  const root=mkdtempSync(join(tmpdir(),"direct-quarantine-"));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const library=join(root,"library");mkdirSync(library);
  const wire=Buffer.from("input"), inputSha256=createHash("sha256").update(wire).digest("hex");
  for(const kind of ["quarantined-full","frozen-policy"] as const){
    const id=randomUUID(),dir=join(root,id),path=join(library,kind==="frozen-policy"?id+".recovery.rlp":"."+id+"."+"b".repeat(32)+".candidate.rls");
    writeFileSync(path,"data");
    const record=await recordFullRecovery(dir,library,{id,inputSha256,buildSha256:digest,nodes:17,limit:10,cap:1024,target:null,pot:200,stack:500,board:["Jd","Td","9h"],counts:[3,4],encoderSha256:digest,trainingLayout:{}},wire,
      {protocol:"riverline-cuda-worker/1",ok:false,phase:"save",code:"save-rejected",inputSha256,
       recovery:{kind,manifestSha256:digest,archivePath:path,archiveBytes:4,contextVerified:kind==="frozen-policy",
          archiveByteVerified:kind==="frozen-policy",archiveSemanticVerified:false}});
    if(kind==="quarantined-full")await assert.rejects(recoveryArchive(dir,library,record),/CUDA_FULL_QUARANTINED/);
    else assert.equal(await recoveryArchive(dir,library,record),join(dir,"policy.rlp"));
    assert(!existsSync(join(library,id+".rls")));
  }
});
