import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync, readdirSync } from "node:fs";
import { basename, isAbsolute, join, resolve } from "node:path";
import {
  residentWorkerSource,
  mainlineWorkerSource,
  riverBinary16Storage, nativeStorageModules, storageTargetProtocol,
} from "../contracts/solver/resident-worker-pin.ts";
import type { residentApi } from "./engines/resident-flop.ts";
import type { StorageTargetCapability } from "../contracts/solver/storage-target.ts";
import { assertStorageCapability } from "./engines/storage-target-binding.ts";
export type ResidentPin = {
  sourceCommit: string;
  manifestSha256: string;
  buildSha256: string;
};
export type ResidentOption = {
  studyHost?: import("./engines/resident-evaluation.ts").StudyHost;
  residentFlop?: Parameters<typeof residentApi>[0];
  residentIssue?: "driver" | "python";
};
const hash = (data: Buffer) => createHash("sha256").update(data).digest("hex");

// No PATH, registry commands or user launch arguments can nominate the executable.
// Only trust registered x64 Python Software Foundation builds signed on this PC.
function registeredPython(system: string) {
  const probe = [
    "$ErrorActionPreference='Stop';",
    "foreach($h in 'HKCU','HKLM'){foreach($v in '3.14','3.13','3.12','3.11'){",
    "$key=Get-Item -LiteralPath ($h+':\\Software\\Python\\PythonCore\\'+$v+'\\InstallPath') -ErrorAction SilentlyContinue;",
    "if(!$key){continue};$p=$key.GetValue('ExecutablePath');",
    "if(!$p -or $p -notmatch '^[A-Za-z]:\\\\.+\\\\python\\.exe$' -or !(Test-Path -LiteralPath $p -PathType Leaf)){continue};",
    "$sig=Get-AuthenticodeSignature -LiteralPath $p;",
    "if($sig.Status -eq 'Valid' -and $sig.SignerCertificate.Subject -match '^CN=Python Software Foundation,'){",
    "[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($p));exit 0}}}",
  ].join("");
  try {
    const encoded = execFileSync(
      join(system, "WindowsPowerShell/v1.0/powershell.exe"),
      ["-NoProfile", "-NonInteractive", "-Command", probe],
      {
        encoding: "ascii",
        windowsHide: true,
        timeout: 5500,
        env: {
          ...process.env,
          PSModulePath: join(system, "WindowsPowerShell/v1.0/Modules"),
        },
      },
    ).trim();
    const python = Buffer.from(encoded, "base64").toString("utf8");
    if (!isAbsolute(python)) return;
    const check = execFileSync(
      python,
      [
        "-I",
        "-S",
        "-B",
        "-c",
        "import sys,ctypes;print(int((3,11)<=sys.version_info[:2]<(3,15) and ctypes.sizeof(ctypes.c_void_p)==8))",
      ],
      { encoding: "ascii", windowsHide: true, timeout: 2000 },
    );
    if (check.trim() === "1") return python;
  } catch {
    /* Optional dependency unavailable. Never attempt another backend for a GPU request. */
  }
}

export function desktopStudy(
  root: string,
  resident: ResidentOption,
  packagedPython?: string,
  findPython = registeredPython,
): ResidentOption {
  const python =
    resident.residentFlop?.python ??
    packagedPython ??
    findPython(join(process.env.SystemRoot ?? "C:\\Windows", "System32"));
  if (!python) return resident;
  const evaluationRoot = resolve(root, "study-runtime");
  return {
    ...resident,
    studyHost: { python, evaluationRoot },
    ...(resident.residentFlop
      ? { residentFlop: { ...resident.residentFlop, evaluationRoot } }
      : {}),
  };
}

export function desktopResident(
  root: string,
  pin: ResidentPin,
  system = join(process.env.SystemRoot ?? "C:\\Windows", "System32"),
  findPython = registeredPython,
): ResidentOption {
  const base = resolve(root, "gpu");
  const manifest = readFileSync(join(base, "resident-manifest.json"));
  if (hash(manifest) !== pin.manifestSha256)
    throw Error("CUDA_MANIFEST_MISMATCH");
  const info = JSON.parse(manifest.toString("utf8"));
  const mainline = pin.sourceCommit === mainlineWorkerSource;
  if (
    info.schema !== "riverline-resident-distribution/1" ||
    info.protocol !== "riverline-cuda-worker/1" ||
    info.sourceCommit !== pin.sourceCommit ||
    (!mainline && pin.sourceCommit !== residentWorkerSource) ||
    JSON.stringify(info.averageStorageOptions) !==
      JSON.stringify(mainline ? ["fp32"] : ["fp32", riverBinary16Storage]) ||
    info.buildSha256 !== pin.buildSha256
  )
    throw Error("CUDA_MANIFEST_MISMATCH");
  const files = readdirSync(base, { recursive: true, withFileTypes: true });
  if (
    files.some((f) => f.isSymbolicLink()) ||
    files.filter((f) => f.isFile()).length !== info.files.length + 1
  )
    throw Error("CUDA_INVENTORY_MISMATCH");
  for (const f of info.files) {
    const path = join(base, f.file);
    if (realpathSync(path).toLowerCase() !== path.toLowerCase())
      throw Error("CUDA_REDIRECTED_PAYLOAD");
    const bytes = readFileSync(path);
    if (bytes.length !== f.bytes || hash(bytes) !== f.sha256)
      throw Error("CUDA_FILE_MISMATCH");
  }
  let storageTargets: StorageTargetCapability | undefined;
  if (mainline && storageTargetProtocol === "asksolver-storage-target/1") {
    // The native annex must not alter the historical/default worker identity.
    const annex = nativeStorageModules.map((n) => "cuda/worker/" + n + ".py");
    const inventory = info.files as {file:string; bytes:number; sha256:string}[];
    if(annex.some(n=>!inventory.some(f=>f.file===n))) throw Error("CUDA_NATIVE_ANNEX_MISSING");
    const nativeHash = createHash("sha256");
    for (const f of [...inventory].sort((a,b)=>a.file<b.file?-1:a.file>b.file?1:0)) {
      if(f.file==="cuda/worker/native.cpp"||f.file==="target/resident/resident.sha256")continue;
      if(!/^[a-f0-9]{64}$/.test(f.sha256))throw Error("CUDA_NATIVE_ANNEX_INVALID");
      nativeHash.update(basename(f.file)+"\0").update(Buffer.from(f.sha256,"hex"));
    }
    storageTargets=assertStorageCapability(root,info.storageTargets,pin.sourceCommit,[
      "gpu/cuda/worker/worker.py","gpu/cuda/worker/packed_native.py","gpu/target/resident/resident.dll",
      "study-runtime/study/gpu_frozen.py","study-runtime/study/frozen_source.py",
      "study-runtime/study/storage_target.py","study-runtime/study/parallel_full.py",
      "study-runtime/study/archive.py","study-runtime/study/stream_eval.py","study-runtime/study/stream_eval.cpp",
      ...((info.storageTargets as {gpuPolicy?:unknown})?.gpuPolicy?["study-runtime/study/gpu_policy_frozen.py","study-runtime/study/policy_archive.py","study-runtime/study/policy_view.py","study-runtime/study/policy_views.py","study-runtime/study/policy_equity.py","study-runtime/study/policy_hybrid.py"]:[]),
    ],nativeHash.digest("hex"));
    if(JSON.stringify(storageTargets.profiles)!==JSON.stringify([
      "s3-valued-full/1","s3-valued-standard/1","s3-valued-compact/1",...(storageTargets.gpuPolicy?["policy-lossless-1"]:[])
    ]))throw Error("CUDA_STORAGE_PROFILE_MISMATCH");
  } else if(info.storageTargets!==undefined) {
    throw Error("CUDA_STORAGE_CAPABILITY_NOT_PINNED");
  }
  if (
    !["nvcuda.dll", "nvml.dll"].every((file) => existsSync(join(system, file)))
  )
    return { residentIssue: "driver" };
  const python = findPython(system);
  return python
    ? {
        residentFlop: {
          python,
          worker: join(base, "cuda/worker/worker.py"),
          buildSha256: pin.buildSha256,
          ...(storageTargets ? {storageTargets} : {}),
          ...(mainline
            ? { sourceCommit: mainlineWorkerSource }
            : { riverBinary16: true as const }),
        },
      }
    : { residentIssue: "python" };
}
