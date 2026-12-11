import { cpuThreads } from "./cpu-execution.ts";
import {
  cudaAlgorithm,
  gpuExecutionSchema,
  type GpuExecution,
} from "../../contracts/solver/gpu-execution.ts";
import {
  cudaWorkerFromEnvironment,
  checkCudaWorker,
  type CudaWorker,
} from "./cuda-worker.ts";
import { decideCpuFallback } from "./gpu-admission.ts";
import {
  cpuExecutionSchema,
  type CpuExecution,
} from "../../contracts/solver/cpu-execution.ts";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  mkdirSync,
  writeFileSync,
  readFileSync,
  lstatSync,
  existsSync,
} from "node:fs";
import { resolve, join, dirname } from "node:path";
import { nativeEnginePath } from "./native-distribution.ts";
import {
  engineCommandSchema,
  engineCommit,
  engineEventSchema,
  engineIdentitySchema,
  engineProtocol,
} from "../../contracts/solver/engine.ts";
import type {
  EngineEvent,
  EngineIdentity,
} from "../../contracts/solver/engine.ts";

import { fingerprintFile } from "../blob-file.ts";
import { parseSolverInput, type SolverInput } from "../analysis/model.ts";
import { solverModel } from "../../contracts/solver/model-capabilities.ts";
import { takeEngineSearchSlot } from "./search-budget.ts";
import { closeResidentQueries } from "./query-session.ts";

const digest = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex");
export type EngineRunResult = {
  identity: EngineIdentity;
  status: "completed" | "cancelled" | "failed" | "interrupted";
  binaryHash: string;
  cpuExecution?: CpuExecution;
  gpuExecution?: GpuExecution;
  failureCode?: string;
  fallbackReason?: string;
  error?: string;
  native?: { path: string; hash: string; bytes: number };
  summary?: { path: string; hash: string; bytes: number };
  nodes?: { path: string; hash: string; bytes: number; history: number[] }[];
  cancelLatencyMs?: number;
};

/** No workspace state here: caller owns job transitions and atomic artifact publication. */
export function startEngine(
  input: SolverInput,
  options: Parameters<typeof startEngineUnscheduled>[1],
) {
  const parsed = parseSolverInput(input);
  const directory = resolve(options.directory);
  const release = takeEngineSearchSlot();
  try {
    // Reserve the fresh attempt synchronously even if resident queries are active.
    mkdirSync(directory, { recursive: false });
  } catch (error) {
    release();
    throw error;
  }
  let run: ReturnType<typeof startEngineUnscheduled> | undefined;
  let pending: { action: "cancel" | "interrupt"; at: number } | undefined;
  const currentStop = () => pending;
  const result = closeResidentQueries()
    .then(async (): Promise<EngineRunResult> => {
      const cuda =
        options.experimentalCuda &&
        parsed.schemaVersion === 8 &&
        parsed.board.length >= 4 &&
        !pending
          ? cudaWorkerFromEnvironment()
          : undefined;
      let fallbackReason: string | undefined =
        options.experimentalCuda && !pending && !cuda
          ? "该配置没有可用的 CUDA 后端，已按原树使用 CPU"
          : undefined;
      const deadline = performance.now() + parsed.limits.maxSeconds * 1000;
      if (cuda) {
        const inputPath = join(directory, "gpu-preflight-input.json");
        const bytes = Buffer.from(JSON.stringify(parsed));
        writeFileSync(inputPath, bytes, { flag: "wx" });
        const check = checkCudaWorker(
          cuda,
          nativeEnginePath("solver"),
          inputPath,
          digest(bytes),
          parsed.limits.maxMemoryBytes,
          Math.max(1, Math.min(5000, Math.floor(deadline - performance.now()))),
        );
        if (check.useCuda && performance.now() < deadline && !pending) {
          const gpuDirectory = join(directory, "cuda-attempt");
          mkdirSync(gpuDirectory, { recursive: false });
          run = startEngineUnscheduled(
            parsed,
            { ...options, directory: gpuDirectory },
            pending,
            cuda,
            deadline,
          );
          const gpu = await run.result;
          if (gpu.failureCode !== "gpu-out-of-memory" || !options.beforeSpawn)
            return gpu;
          const stopped = currentStop();
          if (stopped)
            return {
              ...gpu,
              status: stopped.action === "cancel" ? "cancelled" : "interrupted",
            };
          const remaining = Math.floor(deadline - performance.now());
          let rejection: string | undefined;
          if (!pending && remaining > 0) {
            try {
              rejection = options.beforeSpawn();
            } catch (e) {
              rejection = String(e);
            }
          }
          const fallback = decideCpuFallback({
            failure: "cuda-out-of-memory",
            cpuAlreadyAttempted: false,
            cancelRequested: pending !== undefined,
            validResultPublished: false,
            // A typed CUDA terminal acknowledgement and a clean process close are required.
            gpuReleased: true,
            cpuRamAfterRelease:
              rejection === undefined ? "fits" : "insufficient",
            remainingMs: remaining,
          });
          if (fallback.action !== "retry-cpu")
            return { ...gpu, error: rejection ?? gpu.error };
          fallbackReason = "显存不足，已按原树和剩余时限转用 CPU";
          const cpuDirectory = join(directory, "cpu-fallback");
          mkdirSync(cpuDirectory, { recursive: false });
          run = startEngineUnscheduled(
            parsed,
            {
              ...options,
              directory: cpuDirectory,
              attempt: (options.attempt ?? 1) + 1,
            },
            pending,
            undefined,
            deadline,
          );
          return { ...(await run.result), fallbackReason };
        }
        fallbackReason =
          "reason" in check ? check.reason : "CUDA 预检未及时完成";
      }
      run = startEngineUnscheduled(
        parsed,
        { ...options, directory },
        pending,
        undefined,
        cuda ? deadline : undefined,
      );
      return { ...(await run.result), fallbackReason };
    })
    .finally(release);
  return {
    result,
    cancel: () => {
      pending ??= { action: "cancel", at: performance.now() };
      if (run) run.cancel();
    },
    interrupt: () => {
      pending ??= { action: "interrupt", at: performance.now() };
      if (run) run.interrupt();
    },
  };
}
function startEngineUnscheduled(
  input: SolverInput,
  options: {
    directory: string;
    jobId?: string;
    attempt?: number;
    onEvent?: (event: EngineEvent) => void;
    beforeSpawn?: () => string | undefined;
    experimentalCuda?: boolean;
  },
  stoppedBeforeSpawn?: { action: "cancel" | "interrupt"; at: number },
  cuda?: CudaWorker,
  deadline?: number,
): {
  result: Promise<EngineRunResult>;
  cancel: () => void;
  interrupt: () => void;
} {
  const parsed = input;
  const binary = nativeEnginePath("solver");
  const model = solverModel(parsed.schemaVersion);
  const directory = options.directory;
  const inputBytes = Buffer.from(JSON.stringify(parsed));
  if (inputBytes.length > 1_048_576) throw Error("input exceeds 1MiB");
  const identity = {
    requestId: randomUUID(),
    jobId: options.jobId ?? randomUUID(),
    attempt: options.attempt ?? 1,
    specHash: digest(inputBytes),
  };
  engineCommandSchema.parse({
    protocolVersion: engineProtocol,
    operation: "solve",
    identity,
  });
  const binaryHash = cuda
    ? digest(
        Buffer.from(
          JSON.stringify(
            [
              cuda.script,
              cuda.implementation,
              cuda.verifier,
              binary,
              ...[
                "physical_cards.py",
                "solver_gpu/driver.py",
                "solver_gpu/kernels.py",
                "solver_gpu/prefix.py",
                "solver_gpu/ptx.py",
                "solver_gpu/resources.py",
              ]
                .map((name) => join(dirname(cuda.script), name))
                .filter(existsSync),
            ].map((path) => digest(readFileSync(path))),
          ),
        ),
      )
    : digest(readFileSync(binary));
  const doNothing = () => {};
  let rejection: string | undefined;
  if (!stoppedBeforeSpawn && options.beforeSpawn) {
    try {
      rejection = options.beforeSpawn();
    } catch (error) {
      rejection = error instanceof Error ? error.message : String(error);
    }
  }
  if (deadline !== undefined && performance.now() >= deadline)
    rejection ??= "作业总时限已耗尽，未启动求解器。";
  if (stoppedBeforeSpawn || rejection !== undefined)
    return {
      cancel: doNothing,
      interrupt: doNothing,
      result: Promise.resolve({
        identity,
        binaryHash,
        status:
          stoppedBeforeSpawn?.action === "cancel"
            ? "cancelled"
            : stoppedBeforeSpawn?.action === "interrupt"
              ? "interrupted"
              : "failed",
        cancelLatencyMs:
          stoppedBeforeSpawn?.action === "cancel"
            ? performance.now() - stoppedBeforeSpawn.at
            : undefined,
        error: rejection,
      }),
    };
  writeFileSync(join(directory, "input.json"), inputBytes, { flag: "wx" });
  const threads = cuda ? 1 : cpuThreads();
  const remainingMs =
    deadline === undefined
      ? undefined
      : Math.max(1, Math.floor(deadline - performance.now()));
  const child = spawn(
    cuda?.python ?? binary,
    cuda
      ? [
          cuda.script,
          "worker",
          directory,
          "--cpu",
          binary,
          "--verifier",
          cuda.verifier,
        ]
      : [model.worker, directory],
    {
      env: {
        ...process.env,
        RIVERLINE_SOLVER_THREADS: String(threads),
        ...(cuda
          ? {
              PYTHONUTF8: "1",
              RIVERLINE_CUDA_REMAINING_MS: String(remainingMs),
            }
          : {}),
      },
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    },
  );
  let pending = Buffer.alloc(0),
    stderr = "",
    seq = -1,
    hello = false;
  let execution: CpuExecution | undefined;
  let gpuExecution: GpuExecution | undefined;
  let started = false,
    terminal: EngineEvent | undefined,
    failure: string | undefined,
    inputFailure: NodeJS.ErrnoException | undefined;
  let cancelRequestedAt: number | undefined,
    cancelledEarly = false,
    forced = false;
  let cancellationTimer: ReturnType<typeof setTimeout> | undefined;
  const send = (operation: "solve" | "cancel") => {
    if (!child.stdin.destroyed)
      child.stdin.write(
        `${JSON.stringify({ protocolVersion: engineProtocol, operation, identity })}\n`,
      );
  };
  const cancel = () => {
    if (terminal || forced || cancelRequestedAt) return;
    cancelRequestedAt = performance.now();
    if (hello) send("cancel");
    else cancelledEarly = true;
    cancellationTimer = setTimeout(() => {
      forced = true;
      child.kill();
    }, model.cancelTimeoutMs);
  };
  const interrupt = () => {
    forced = true;
    child.kill();
  };
  const fail = (message: string) => {
    failure ??= message;
    child.kill();
  };
  const timeout = setTimeout(
    () => fail("worker wall-time budget exceeded"),
    Math.min(
      (parsed.limits.maxSeconds + model.publishAllowanceSeconds) * 1000,
      remainingMs ?? Infinity,
    ),
  );
  const result = new Promise<EngineRunResult>((resolveResult) => {
    child.on("error", (error) => {
      failure = error.message;
    });
    child.stdin.on("error", (error) => {
      if (!terminal) inputFailure = error;
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr = (stderr + chunk.toString("utf8")).slice(-65536);
    });
    child.stdout.on("data", (chunk: Buffer) => {
      pending = Buffer.concat([pending, chunk]);
      try {
        let newline: number;
        while ((newline = pending.indexOf(10)) >= 0) {
          if (newline > 262143) throw Error("overlong engine frame");
          const event = engineEventSchema.parse(
            JSON.parse(pending.subarray(0, newline).toString("utf8")),
          );
          pending = pending.subarray(newline + 1);
          if (terminal || event.seq <= seq)
            throw Error("out-of-order or post-terminal engine event");
          seq = event.seq;
          if (event.kind === "hello") {
            if (
              hello ||
              seq !== 0 ||
              event.identity !== null ||
              event.payload.engineCommit !== engineCommit ||
              event.payload.algorithmId !==
                (cuda ? cudaAlgorithm : "upstream-dcfr-gamma3-v1") ||
              JSON.stringify(event.payload.features) !==
                JSON.stringify(["bincode"]) ||
              event.payload.resume !== false
            )
              throw Error("engine handshake mismatch");
            if (cuda) {
              gpuExecution = gpuExecutionSchema.parse(event.payload.execution);
              if (
                gpuExecution.workerPid !== child.pid ||
                (process.platform === "win32" &&
                  gpuExecution.jobContainment !== "win32-kill-on-close")
              )
                throw Error("CUDA worker ownership or containment differs");
            } else {
              execution = cpuExecutionSchema.parse(event.payload.execution);
              if (execution.threads !== threads)
                throw Error(
                  "worker CPU threads differ from requested execution",
                );
            }
            hello = true;
            send("solve");
            if (cancelledEarly) send("cancel");
          } else {
            if (
              !hello ||
              JSON.stringify(event.identity) !== JSON.stringify(identity)
            )
              throw Error("engine identity mismatch");
            if (event.kind === "started") {
              if (started) throw Error("duplicate start");
              started = true;
            } else if (!started) throw Error("engine result before start");
            if (["completed", "cancelled", "failed"].includes(event.kind))
              terminal = event;
          }
          options.onEvent?.(event);
        }
        if (pending.length >= 262144) throw Error("unterminated engine frame");
      } catch (error) {
        fail(error instanceof Error ? error.message : String(error));
      }
    });
    child.on("close", (code, signal) => {
      clearTimeout(timeout);
      clearTimeout(cancellationTimer);
      const base = {
        identity,
        binaryHash,
        cpuExecution: execution,
        gpuExecution,
        cancelLatencyMs: cancelRequestedAt
          ? performance.now() - cancelRequestedAt
          : undefined,
      };
      // A cancelled worker may close stdin before the cancel write completes.
      // Only its validated terminal acknowledgement can make EPIPE harmless.
      if (
        inputFailure &&
        !(
          inputFailure.code === "EPIPE" &&
          cancelRequestedAt &&
          (terminal?.kind === "cancelled" || terminal?.kind === "completed")
        )
      )
        failure ??= `worker input: ${inputFailure.message}`;
      if (
        failure ||
        code !== 0 ||
        signal ||
        forced ||
        pending.length ||
        !terminal
      ) {
        resolveResult({
          ...base,
          status: forced ? "interrupted" : "failed",
          error: failure ?? `worker exited ${code}/${signal}: ${stderr}`,
        });
        return;
      }
      if (terminal.kind !== "completed") {
        resolveResult({
          ...base,
          status: terminal.kind === "cancelled" ? "cancelled" : "failed",
          failureCode:
            cuda &&
            terminal.payload.code === "gpu-out-of-memory" &&
            terminal.payload.gpuReleased === true
              ? "gpu-out-of-memory"
              : undefined,
          error: String(
            terminal.payload.message ?? terminal.payload.code ?? "",
          ),
        });
        return;
      }
      try {
        if (
          terminal.payload.nativeFile !== "solution.bin" ||
          terminal.payload.summaryFile !== "summary.json"
        )
          throw Error("unexpected artifact name");
        const inspect = (name: string) => {
          if (model.fileBacked && name === "solution.bin") {
            const path = join(directory, name);
            return fingerprintFile(path, 2147483648);
          }
          const path = join(directory, name),
            stat = lstatSync(path);
          if (
            !stat.isFile() ||
            stat.isSymbolicLink() ||
            stat.size > 67_108_864 ||
            stat.size === 0
          )
            throw Error("invalid artifact size/type");
          const bytes = readFileSync(path);
          return { path, hash: digest(bytes), bytes: bytes.length };
        };
        const native = inspect("solution.bin"),
          summary = inspect("summary.json");
        const report = JSON.parse(readFileSync(summary.path, "utf8")) as {
          execution?: unknown;
          gpuExecution?: unknown;
          engineCommit?: string;
          identity?: unknown;
          nodes?: {
            path: number[];
            file: string;
            hash: string;
            bytes: number;
          }[];
        };
        if (
          report.engineCommit !== engineCommit ||
          JSON.stringify(engineIdentitySchema.parse(report.identity)) !==
            JSON.stringify(identity)
        )
          throw Error("artifact identity mismatch");
        if (cuda) {
          if (
            JSON.stringify(
              gpuExecutionSchema.parse(report.gpuExecution ?? report.execution),
            ) !== JSON.stringify(gpuExecution)
          )
            throw Error("summary CUDA execution differs from worker handshake");
        } else if (
          JSON.stringify(cpuExecutionSchema.parse(report.execution)) !==
          JSON.stringify(execution)
        )
          throw Error("summary CPU execution differs from worker handshake");
        const paths =
          parsed.schemaVersion !== 1
            ? []
            : [[], [0], [0, 0], [1], [1, 0], [1, 1]];
        if (
          !Array.isArray(report.nodes) ||
          report.nodes.length !== paths.length
        )
          throw Error("node index incomplete");
        const nodes = report.nodes.map((node, index) => {
          if (
            node.file !== `node-${index}.json` ||
            JSON.stringify(node.path) !== JSON.stringify(paths[index])
          )
            throw Error("node index mismatch");
          const page = inspect(node.file);
          if (page.hash !== node.hash || page.bytes !== node.bytes)
            throw Error("node hash mismatch");
          return { ...page, history: node.path };
        });
        resolveResult({ ...base, status: "completed", native, summary, nodes });
      } catch (error) {
        resolveResult({ ...base, status: "failed", error: String(error) });
      }
    });
  });
  return { result, cancel, interrupt };
}
