import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { basename, dirname, join, isAbsolute } from "node:path";

import {
  mainlineWorkerSource as sourceCommit,
  mainlineModules,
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
export function stageResident(source, target) {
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
  const py = mainlineModules.map((x) => "cuda/worker/" + x + ".py");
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
  const build = createHash("sha256");
  for (const f of files)
    if (f.file !== cpp && f.file !== stamp)
      build
        .update(basename(f.file) + "\0")
        .update(Buffer.from(f.sha256, "hex"));
  const buildSha256 = build.digest("hex");
  const workerHash = run("python", ["-I", "-S", "-B", "-c",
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
  const bytes = JSON.stringify({
    schema: "riverline-resident-distribution/1",
    sourceCommit,
    protocol: "riverline-cuda-worker/1",
    averageStorageOptions: ["fp32"],
    buildSha256,
    files,
  });
  writeFileSync(join(target, "resident-manifest.json"), bytes, { flag: "wx" });
  return {
    sourceCommit,
    manifestSha256: sha(bytes).toString("hex"),
    buildSha256,
  };
}
