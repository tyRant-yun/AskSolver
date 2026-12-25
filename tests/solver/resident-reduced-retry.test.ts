import test from "node:test";
import assert from "node:assert/strict";
import { createHash,randomUUID } from "node:crypto";
import { mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync,rmSync,readdirSync,cpSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join,basename } from "node:path";
import { residentApi,freezeResidentFlop } from "../../runtime/engines/resident-flop.ts";
import { managedStudies } from "../../runtime/analysis/managed-studies.ts";
import { mainlineModules,mainlineWorkerSource } from "../../contracts/solver/resident-worker-pin.ts";

const MiB=1024**2, hash=(s:string|Buffer)=>createHash("sha256").update(s).digest("hex");
const menu={bet:"33%",raise:"@1:60%"};
const request={profile:"resident-flop-cfr-plus/1",minBetCbb:100,vramCapBytes:1024*MiB,
  input:{caseId:"retry-fixture",schemaVersion:8,pot:2000,stack:9000,board:["8h","7d","2c"],
    ranges:[{KdAc:1},{"3d4d":1}],streetMenus:{flop:[menu,menu],turn:[menu,menu],river:[menu,menu]},
    locks:[],limits:{maxMemoryBytes:2048*MiB,maxSeconds:65,maxIterations:4,targetExploitability:0}}};

test("reduced retry validates the bounded source receipt before encoding, without starting a second worker reader",{
  skip:process.platform!=="win32"
},async t=>{
  const root=mkdtempSync(join(tmpdir(),"asks-reduced-retry-"));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const workerDir=join(root,"cuda","worker"),dll=join(root,"target","resident","resident.dll");
  const evalRoot=join(root,"study-runtime"), id=randomUUID(), dir=join(root,"resident-flop-v1",id);
  for(const path of [join(workerDir,"kernels"),join(root,"target","resident"),
    join(evalRoot,"study"),join(evalRoot,"cuda","worker"),dir])mkdirSync(path,{recursive:true});
  writeFileSync(dll,"fake");
  const files=mainlineModules.map(name=>join(workerDir,name+".py"));
  for(const file of files)writeFileSync(file,"");
  const build=createHash("sha256");
  for(const f of [...files,dll].sort())build.update(basename(f)+"\0").update(Buffer.from(hash(readFileSync(f)),"hex"));
  const buildSha256=build.digest("hex"), wire=freezeResidentFlop(request).wire;
  const summary={buildSha256,inputSha256:hash(wire),limitBytes:1024*MiB,
    estimatedGpuBufferBytes:32,runtimeMarginBytes:384*MiB,reserveBytes:512*MiB,publicNodes:17,fp32TableBytes:32,
    device:{uuid:"fixture",cudaFreeBytes:2*1024**3,nvmlFreeBytes:2*1024**3},algorithm:"alternating-cfr-plus-linear-f32/1",
    contextVerified:true,quality:"not-evaluated",stopReason:"iteration-limit",policyValidated:true,archiveVerified:false,
    gpu:{nodes:17,rounds:4,owned:32,state_bytes:32,bb_ev:0,sb_ev:0,half_pct:1},
    memory:{resident_samples:3,local_peak:32,local_floor:32,nonlocal_peak:0,nonlocal_base:0}};
  const data=Buffer.from(JSON.stringify({format:"riverline-resident-policy/1",outcome:"complete",input:wire,banks:[],summary}));
  const manifest=hash(data), length=Buffer.alloc(8); length.writeBigUInt64LE(BigInt(data.length));
  const policy=Buffer.concat([Buffer.from("fixture"),data,Buffer.from(manifest,"hex"),length,Buffer.from("RLFP32V1")]);
  const source=join(dir,"policy.rlp"), receiptPath=join(dir,"receipt.json"), frozen=join(dir,"frozen.json");
  writeFileSync(source,policy);writeFileSync(frozen,wire);writeFileSync(receiptPath,JSON.stringify({...summary,manifestSha256:manifest}));
  const catalog=managedStudies(root), python=join(root,"intentionally-missing-python.exe");
  let acquisitions=0,releases=0,opens=0;
  const lib={catalog,host:{compact:true as const,python,evaluationRoot:evalRoot},
    acquire:()=>{acquisitions++;return ()=>{releases++;};},open:async()=>{opens++;}};
  const api=residentApi({python,worker:join(workerDir,"worker.py"),buildSha256,sourceCommit:mainlineWorkerSource,
    evaluationRoot:evalRoot},root,undefined,lib);
  t.after(()=>api.close());
  const cmd={op:"archive",id,manifest,storageMode:"compact"};
  // Unpinned encoder is detected only after manifest identity is accepted.
  // The replaced path used to fail at the missing native reader even earlier.
  await assert.rejects(api(cmd),/CUDA_EVAL_UNAVAILABLE/);
  assert.equal(acquisitions,1); assert.equal(releases,1); assert.equal(opens,0);
  const stale={...summary,gpu:{...summary.gpu,rounds:3},manifestSha256:manifest};
  writeFileSync(receiptPath,JSON.stringify(stale));
  await assert.rejects(api(cmd),/CUDA_REOPEN_FAILED/);
  assert.equal(acquisitions,1);
  writeFileSync(receiptPath,JSON.stringify({...summary,manifestSha256:manifest}));
  const changed=Buffer.from(policy); changed[changed.length-49]^=1;
  writeFileSync(source,changed);
  await assert.rejects(api(cmd),/CUDA_REOPEN_FAILED/);
  assert.equal(acquisitions,1);
  writeFileSync(source,policy);
  assert.deepEqual(readFileSync(source),policy);assert.equal(existsSync(receiptPath),true);
  assert.deepEqual(readdirSync(catalog.library),[]);assert.deepEqual(catalog.list().entries,[]);
});

// Optional actual Product -> pinned evaluator -> archive -> registered catalogue
// regression. The source is a synthetic fixed policy, never a trained tree.
const core=process.env.ASKSOLVER_RETRY_FIXTURE_CORE;
const dllCache=process.env.ASKSOLVER_RETRY_FIXTURE_DLL_CACHE;
test("pinned real reduced conversion accepts tiny committed RLP and rejects corrupt bank without native reader",{
  skip:process.platform!=="win32" || !core || !dllCache,timeout:120000
},async t=>{
  const root=mkdtempSync(join(tmpdir(),"asks-reduced-real-retry-"));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const workerDir=join(root,"cuda","worker"),dll=join(root,"target","resident","resident.dll");
  const evalRoot=join(root,"study-runtime"), id=randomUUID(), dir=join(root,"resident-flop-v1",id);
  for(const path of [join(workerDir,"kernels"),join(root,"target","resident"),dir])mkdirSync(path,{recursive:true});
  writeFileSync(dll,"fake");
  const files=mainlineModules.map(name=>join(workerDir,name+".py"));
  for(const file of files)writeFileSync(file,basename(file)==="worker.py"?"raise RuntimeError('test forbids native worker invocation')\n":"");
  const build=createHash("sha256");
  for(const f of [...files,dll].sort())build.update(basename(f)+"\0").update(Buffer.from(hash(readFileSync(f)),"hex"));
  const buildSha256=build.digest("hex");
  const tiny=structuredClone(request); tiny.input.streetMenus={flop:[{bet:"jam",raise:""},{bet:"jam",raise:""}],turn:[{bet:"jam",raise:""},{bet:"jam",raise:""}],river:[{bet:"jam",raise:""},{bet:"jam",raise:""}]};
  const wire=freezeResidentFlop(tiny).wire;
  execFileSync(process.execPath,["--import","tsx","--input-type=module","-e",
    "import {stageStudy} from './desktop/stage-resident.mjs'; stageStudy(process.argv[1],process.argv[2]);",core!,evalRoot]);
  mkdirSync(join(evalRoot,"target"),{recursive:true});
  cpSync(dllCache!,join(evalRoot,"target","study"),{recursive:true});
  const python=execFileSync("python",["-I","-B","-c","import sys; print(sys.executable)"],{encoding:"utf8"}).trim();
  writeFileSync(join(dir,"frozen.json"),wire);
  const source=join(dir,"policy.rlp"), receiptPath=join(dir,"receipt.json");
  const program=`
import json, sys
from pathlib import Path
from hashlib import sha256
import numpy as np
sys.path.insert(0,sys.argv[1])
from study.rlp import _reader
from study.stream_eval import _library
# Require the pre-existing matching evaluator, never compile as part of this fixture.
import subprocess
subprocess.run=lambda *a,**k: (_ for _ in ()).throw(RuntimeError('fixture evaluator cache missing'))
_library()
reader=_reader(None)
folder=Path(sys.argv[2]); raw=(folder/'frozen.json').read_bytes(); spec=json.loads(raw)
game=reader.Game(spec); tree=reader.Tree(game); tree.layouts(game.masks,game.cards)
summary=dict(buildSha256=sys.argv[3],inputSha256=sha256(raw).hexdigest(),limitBytes=1024**3,
    estimatedGpuBufferBytes=tree.state,runtimeMarginBytes=384*1024**2,reserveBytes=512*1024**2,
    publicNodes=tree.nodes,fp32TableBytes=tree.state,handCounts=game.widths,
    device=dict(uuid='fixture',cudaFreeBytes=2*1024**3,nvmlFreeBytes=2*1024**3),algorithm='alternating-cfr-plus-linear-f32/1',
    contextVerified=True,quality='not-evaluated',stopReason='iteration-limit',policyValidated=True,archiveVerified=True,
    gpu=dict(nodes=tree.nodes,rounds=4,owned=tree.state,state_bytes=tree.state,bb_ev=0,sb_ev=0,half_pct=1),
    memory=dict(resident_samples=1,local_peak=tree.state,local_floor=tree.state,nonlocal_peak=0,nonlocal_base=0))
banks=[]
with (folder/'policy.rlp').open('xb') as fp:
    for n in reader.bank_sizes(tree):
        rawbank=np.ones(n,'<f4').tobytes(); fp.write(rawbank); banks.append(sha256(rawbank).hexdigest())
    manifest=reader.write_manifest(fp,json.dumps(dict(format=reader.FORMAT,outcome='complete',input=raw.decode(),banks=banks,summary=summary)).encode())
(folder/'receipt.json').write_text(json.dumps(dict(summary,manifestSha256=manifest)))
print(manifest)
`;
  const manifest=execFileSync(python,["-I","-B","-c",program,evalRoot,dir,buildSha256],{encoding:"utf8"}).trim();
  const catalog=managedStudies(root);
  let acquired=0,released=0,opens=0;
  const lib={catalog,host:{compact:true as const,python,evaluationRoot:evalRoot},
    acquire:()=>{acquired++;return ()=>{released++;};},open:async()=>{opens++;}};
  const api=residentApi({python,worker:join(workerDir,"worker.py"),buildSha256,sourceCommit:mainlineWorkerSource,
    evaluationRoot:evalRoot},root,undefined,lib);
  t.after(()=>api.close());
  const original=readFileSync(source),corrupt=Buffer.from(original);corrupt[0]^=1;
  writeFileSync(source,corrupt);
  await assert.rejects(api({op:"archive",id,manifest,storageMode:"compact"}),/CUDA_EVAL_FAILED/);
  assert.deepEqual(readFileSync(source),corrupt); assert.deepEqual(catalog.list().entries,[]);
  writeFileSync(source,original);
  const result=await api({op:"archive",id,manifest,storageMode:"compact"});
  assert(result && typeof result==="object" && "study" in result);
  const saved=catalog.list().entries[0];assert(saved && saved.available);
  assert.equal(saved.receipt.sourceManifestSha256,manifest);assert.equal(saved.receipt.mode,"compact");
  assert.equal(acquired,2);assert.equal(released,2);assert.equal(opens,1);
  assert.deepEqual(readFileSync(source),original);assert.equal(existsSync(receiptPath),true);
});
