import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, lstatSync, realpathSync } from "node:fs";
import { basename, dirname, join, isAbsolute, relative, resolve } from "node:path";

import {
  mainlineWorkerSource as sourceCommit,
  mainlineModules, nativeStorageModules, storageTargetProtocol,
  residentEvaluationSourceSha256,
} from "../contracts/solver/resident-worker-pin.ts";
const sha = (bytes) => createHash("sha256").update(bytes).digest();

// CPU-only installations can read and write Study archives without CUDA.
export function studySources(source, revision) {
  if (!isAbsolute(source) || !/^[a-f0-9]{40}$/.test(revision))
    throw Error("Invalid Solver revision");
  const git = (...args) =>
    execFileSync("git", ["-C", source, ...args], {
      windowsHide: true,
      timeout: 60000,
    });
  const hash = createHash("sha256"),
    files = [];
  for (const dir of ["study", "cuda/worker"]) {
    const names = git("ls-tree", "--name-only", revision + ":" + dir)
      .toString()
      .split("\n")
      .filter((name) => /^[\w.-]+\.(py|cpp|hpp)$/.test(name))
      .sort();
    for (const name of names) {
      const path = dir + "/" + name,
        bytes = git("show", "--no-textconv", revision + ":" + path);
      hash.update(path + "\0").update(sha(bytes));
      files.push({ path, bytes });
    }
  }
  return { files, digest: hash.digest("hex") };
}

export function stageStudy(source, target) {
  if (!isAbsolute(target) || existsSync(target))
    throw Error("Invalid Study stage");
  const { files, digest } = studySources(source, sourceCommit);
  if (digest !== residentEvaluationSourceSha256)
    throw Error("Study source mismatch");
  for (const { path, bytes } of files) {
    const dest = join(target, path);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, bytes, { flag: "wx" });
  }
}

// Compile the host evaluator once. Test the actual codec, including stdlib Zstd.
export function stageEvaluation(python, root) {
  execFileSync(python, ["-I", "-B", "-c", `
import sys
sys.path.insert(0, sys.argv[1])
from study import codec
from study.stream_eval import _library
if codec.unpack(codec.pack(b"study"), 5) != b"study":
    raise ValueError("Study compression unavailable")
_library()
`, root], { windowsHide: true, timeout: 90000 });
}

// Export exact tracked bytes, not another checkout's generated DLL or fixtures.
export function stageResident(source, target, options={}) {
  if (
    process.platform !== "win32" ||
    !isAbsolute(source) ||
    !isAbsolute(target) ||
    existsSync(target)
  )
    throw Error("Use a fresh Windows stage and an absolute solver checkout.");
  const run = (command, args) =>
    execFileSync(command, args, { windowsHide: true, timeout: 60000 });
  const sourceFile = (name) =>
    run("git", [
      "-C",
      source,
      "show",
      "--no-textconv",
      sourceCommit + ":" + name,
    ]);
  const native=storageTargetProtocol==="asksolver-storage-target/1";
  if(native && (!isAbsolute(options.studyRoot??"") || !isAbsolute(options.payloadRoot??"") || !options.python))
    throw Error("Storage capability requires the exact compiled Study stage");
  const baselinePy=mainlineModules.map((x) => "cuda/worker/" + x + ".py");
  const annex=native?nativeStorageModules.map(x=>"cuda/worker/"+x+".py"):[];
  const py=[...baselinePy,...annex];
  // worker.build_hash includes every PTX in this pinned directory.
  const kernels = run("git", ["-C", source, "ls-tree", "--name-only",
    sourceCommit + ":cuda/worker/kernels"]).toString().split("\n")
    .filter((name) => /^[\w.-]+\.ptx$/.test(name))
    .map((name) => "cuda/worker/kernels/" + name);
  if (!kernels.length) throw Error("Missing resident kernels");
  const cpp = "cuda/worker/native.cpp",
    dll = "target/resident/resident.dll",
    stamp = "target/resident/resident.sha256";
  for (const name of [...py, ...kernels, cpp]) {
    const path = join(target, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, sourceFile(name), { flag: "wx" });
  }
  run("python", ["-I", "-S", "-B", join(target, "cuda/worker/build.py")]);
  const imports = run("objdump", ["-p", join(target, dll)])
    .toString()
    .match(/DLL Name:\s*\S+/gi);
  if (
    !imports?.length ||
    imports.some((i) => !/^DLL Name:\s*(?:kernel32|msvcrt)\.dll$/i.test(i))
  )
    throw Error("Resident DLL has unreviewed dependencies");
  const files = [...py, ...kernels, cpp, dll, stamp].sort().map((file) => {
    const data = readFileSync(join(target, file));
    return { file, sha256: sha(data).toString("hex"), bytes: data.length };
  });
  const inventoryHash=(includeNative)=>{
    const build=createHash("sha256");
    for(const f of files)
      if(f.file!==cpp&&f.file!==stamp&&(includeNative||!annex.includes(f.file)))
        build.update(basename(f.file)+"\0").update(Buffer.from(f.sha256,"hex"));
    return build.digest("hex");
  };
  const buildSha256=inventoryHash(false);
  const probePython=native?options.python:"python";
  const workerHash = run(probePython, ["-I", ...(!native?["-S"]:[]), "-B", "-c",
    "import sys; sys.path.insert(0,sys.argv[1]); import worker; print(worker.build_hash())",
    join(target, "cuda/worker")]).toString().trim();
  if (workerHash !== buildSha256) throw Error("Worker runtime inventory mismatch");
  if (
    readFileSync(join(target, stamp), "utf8").trim() !==
    [cpp, dll]
      .map((file) => files.find((f) => f.file === file).sha256)
      .join(" ")
  )
    throw Error("Resident native checksum mismatch");
  let storageTargets;
  if(native){
    const probe=JSON.parse(run(probePython,["-I","-B","-c",
      "import sys; sys.path[:0]=[sys.argv[1],sys.argv[2]]; import worker; sys.argv=[worker.__file__,'storage-capabilities','--source-commit',sys.argv[3]]; sys.exit(worker.main())",
      join(target,"cuda/worker"),options.studyRoot,sourceCommit]).toString("utf8"));
    storageTargets=residentStorageCapability(probe,sourceCommit,inventoryHash(true),target,options.studyRoot,options.payloadRoot);
  }
  const bytes = JSON.stringify({
    schema: "riverline-resident-distribution/1",
    sourceCommit,
    protocol: "riverline-cuda-worker/1",
    averageStorageOptions: ["fp32"],
    buildSha256,
    files,
    ...(storageTargets?{storageTargets}:{}),
  });
  writeFileSync(join(target, "resident-manifest.json"), bytes, { flag: "wx" });
  return {
    sourceCommit,
    manifestSha256: sha(bytes).toString("hex"),
    buildSha256,
  };
}


const targetProfiles={
  full:{name:"s3-valued-full/1",layout:"physical",strategyEncoding:"raw-average-fp32",valueCoverage:"precomputed-front/lossless-river-replay"},
  standard:{name:"s3-valued-standard/1",layout:"physical-3",strategyEncoding:"river-positive-simplex/1",valueCoverage:"precomputed-front/residual-river-replay"},
  compact:{name:"s3-valued-compact/1",layout:"physical-2",strategyEncoding:"river-positive-simplex/2",valueCoverage:"precomputed-front/residual-river-replay"},
};
const isSha=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
function verifiedRelativePath(root,name,digest){
  if(!isSha(digest)||typeof name!=="string"||!/^[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)*$/.test(name)||name.split("/").some(x=>x==="."||x===".."))
    throw Error("Invalid storage capability source path");
  const path=resolve(root,name);
  if(!existsSync(path)||!lstatSync(path).isFile()||
      realpathSync(path)!==path||sha(readFileSync(path)).toString("hex")!==digest)
    throw Error("Storage capability source hash mismatch: "+name);
  return path;
}
export function residentStorageCapability(probe,commit,nativeHash,workerRoot,studyRoot,payloadRoot){
  if(probe?.ok!==true||probe.protocol!=="riverline-cuda-worker/1"||
      (probe.libraryBudget!==undefined&&probe.libraryBudget!=="workspace-bytes/1")||
      probe.storageCapability!=="gpu-native-frozen-s3/1"||probe.sourceCommit!==commit||
      probe.nativeBuildSha256!==nativeHash||!isSha(probe.encoderSha256)||
      !isSha(probe.mappingImplementationSha256)||probe.cudaInitialized!==false||
      probe.sourceCommitBasis!=="host-pinned"||probe.recovery!=="native-frozen-writer-index/lease"||
      probe.nativeFormat!=="research-gpu-packed-native/1"||probe.frozenSourceFormat!=="asksolver-frozen-policy-source/1")
    throw Error("Resident storage capability handshake mismatch");
  for(const [mode,e] of Object.entries(targetProfiles)){
    const p=probe.profiles?.[mode];
    if(!p||p.profile!==e.name||p.mode!==mode||p.layout!==e.layout||p.strategyEncoding!==e.strategyEncoding||p.valueCoverage!==e.valueCoverage)
      throw Error("Resident storage target profile mismatch");
  }
  const policy=probe.profiles?.policy;
  const advertisesPolicy=policy!==undefined||probe.policyProducer!==undefined||probe.policyEncoderSha256!==undefined||probe.policyRecovery!==undefined;
  if(advertisesPolicy&&(!policy||policy.profile!=="policy-lossless-1"||policy.mode!=="compact"||policy.layout!=="policy-lossless-1"||policy.strategyEncoding!=="raw-average-fp32"||policy.valueCoverage!=="strategy-reach-only/fixed-policy-lazy"||probe.policyProducer!=="gpu-native-frozen-policy/1"||!isSha(probe.policyEncoderSha256)||probe.policyRecovery!=="asksolver-gpu-native-policy-recovery/1"))throw Error("Resident policy capability mismatch");
  if(Object.keys(probe.profiles).length!==(advertisesPolicy?4:3))throw Error("Unexpected resident storage target profile");
  const files=new Map();
  const record=(path,digest)=>{
    const rel=relative(payloadRoot,path).replaceAll("\\","/");
    if(!rel||rel.startsWith("..")||isAbsolute(rel))throw Error("Storage capability escaped payload");
    if(files.has(rel)&&files.get(rel)!==digest)throw Error("Conflicting storage capability hash");
    files.set(rel,digest);
  };
  const checkPins=(root,pins,relativeName)=>{
    if(!pins||typeof pins!=="object"||Array.isArray(pins))throw Error("Missing storage capability pins");
    for(const [name,digest] of Object.entries(pins)){
      const p=relativeName(name);
      record(verifiedRelativePath(root,p,digest),digest);
    }
  };
  checkPins(workerRoot,probe.workerPins,name=>name.includes("/")?name:"cuda/worker/"+name);
  checkPins(studyRoot,probe.studyPins,name=>name.includes("/")?name:"study/"+name);
  // The exact Git-pinned host evaluator inputs are independently inventoried by
  // stageStudy's source closure, even when not in the runtime probe's Python map.
  for(const name of ["study/stream_eval.cpp","study/policy_codec.hpp","cuda/worker/native.cpp"]){
    const p=join(studyRoot,name);
    record(p,sha(readFileSync(p)).toString("hex"));
  }
  for(const name of ["gpu/cuda/worker/worker.py","gpu/cuda/worker/packed_native.py",
      "study-runtime/study/gpu_frozen.py","study-runtime/study/frozen_source.py",
      "study-runtime/study/storage_target.py","study-runtime/study/parallel_full.py",
      "study-runtime/study/archive.py","study-runtime/study/stream_eval.py","study-runtime/study/stream_eval.cpp"])
    if(!files.has(name))throw Error("Missing storage capability dependency: "+name);
  // Bind the actual compiled evaluator and resident DLL, not just their input source hashes.
  const evalDir=join(studyRoot,"target/study");
  const evaluators=readdirSync(evalDir).filter(n=>/^stream-[a-f0-9]{64}\.dll$/.test(n));
  if(evaluators.length!==1)throw Error("Missing or ambiguous storage evaluator");
  const evaluator=join(evalDir,evaluators[0]);
  const evaluatorStamp=join(evalDir,evaluators[0].replace(/\.dll$/,".sha256"));
  const evaluatorHash=sha(readFileSync(evaluator)).toString("hex");
  if(readFileSync(evaluatorStamp,"utf8").trim()!==evaluatorHash)
    throw Error("Storage evaluator checksum stamp mismatch");
  const encoder=createHash("sha256");
  for(const file of ["gpu_frozen.py","archive.py","parallel_full.py","stream_eval.py","replay.py","codec.py",
      "capacity.py","physical.py","frozen_source.py","storage_target.py"].map(x=>join(studyRoot,"study",x))
      .concat([join(workerRoot,"cuda/worker/export_fast.py"),join(workerRoot,"cuda/worker/packed_native.py"),evaluator]))
    encoder.update(sha(readFileSync(file)));
  if(encoder.digest("hex")!==probe.encoderSha256)throw Error("Storage encoder identity mismatch");
  if(advertisesPolicy){
    const policyFiles=["gpu_policy_frozen.py","gpu_frozen.py","policy_archive.py","codec.py","capacity.py","frozen_source.py","storage_target.py"];
    const policyEncoder=createHash("sha256");
    for(const name of policyFiles){if(!files.has("study-runtime/study/"+name))throw Error("Missing policy encoder source pin: "+name);policyEncoder.update(sha(readFileSync(join(studyRoot,"study",name))));}
    for(const name of ["policy_view.py","policy_views.py","policy_equity.py","policy_hybrid.py"]){if(!files.has("study-runtime/study/"+name))throw Error("Missing policy reader source pin: "+name);}
    for(const path of [join(workerRoot,"cuda/worker/export_fast.py"),join(workerRoot,"cuda/worker/packed_native.py"),evaluator])policyEncoder.update(sha(readFileSync(path)));
    if(policyEncoder.digest("hex")!==probe.policyEncoderSha256)throw Error("Policy encoder identity mismatch");
  }
  const mapping=createHash("sha256");
  for(const name of ["game.py","e6m9.py","resident_layout.py","reader.py","packed_native.py"])
    mapping.update(name+"\0").update(sha(readFileSync(join(workerRoot,"cuda/worker",name))));
  if(mapping.digest("hex")!==probe.mappingImplementationSha256)throw Error("Storage native mapping identity mismatch");
  for(const item of [evaluator,evaluatorStamp,join(workerRoot,"target/resident/resident.dll"),
      join(workerRoot,"target/resident/resident.sha256")])
    record(item,sha(readFileSync(item)).toString("hex"));
  const ordered=[...files].sort(([a],[b])=>a.localeCompare(b)).map(([path,sha256])=>({path,sha256}));
  if(ordered.length>128)throw Error("Storage capability inventory too large");
  return {protocol:"asksolver-storage-target/1",sourceCommit:commit,buildSha256:nativeHash,
    ...(probe.libraryBudget?{libraryBudget:probe.libraryBudget}:{}),
    profiles:[...Object.values(targetProfiles).map(x=>x.name),...(advertisesPolicy?["policy-lossless-1"]:[])],
    ...(advertisesPolicy?{policyStartStreets:["flop"],gpuPolicy:{producer:probe.policyProducer,encoderSha256:probe.policyEncoderSha256,recovery:probe.policyRecovery}}:{}),files:ordered};
}
