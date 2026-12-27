import { randomUUID } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { lockLimitDetail, type LockLimitDetail } from "../../contracts/solver/lock-budget.ts";
import { publicLockDetail } from "../research/lock-budget.ts";
import { experimentVersion, type ExperimentPlan } from "../../contracts/research-opponent.ts";
import { isExperiment, researchOperations as operations } from "../../contracts/research.ts";
import type { SolvePlan } from "../../contracts/research-solve.ts";
import { journalRecords } from "../journal.ts";
import { hash } from "../store.ts";

const submission = z.union([
  operations["experiment.submit"],
  operations["solve.submit"],
]);
export type Submit = z.infer<typeof submission>;
type Result = Record<string, unknown>;
const id = z.string().uuid();
const resultSchema = z.record(z.string(), z.json());
const eventSchema = z.discriminatedUnion("status", [
  z.strictObject({ jobId: id, status: z.literal("queued"), input: submission }),
  z.strictObject({ jobId: id, status: z.literal("alias"), requestId: id }),
  z.strictObject({
    jobId: id,
    status: z.enum(["running", "cancelling", "cancelled"]),
  }),
  z.strictObject({
    jobId: id,
    status: z.literal("succeeded"),
    result: resultSchema,
  }),
  z.strictObject({
    jobId: id,
    status: z.enum(["failed", "interrupted"]),
    message: z.string(),
    limitDetail: lockLimitDetail.optional(),
  }),
]);
type Event = z.infer<typeof eventSchema>;
export type ResearchJob = {
  jobId: string;
  status: Exclude<Event["status"], "alias">;
  result?: Result;
  message?: string;
  limitDetail?: LockLimitDetail;
};

function fault(code: string, message: string) {
  return Object.assign(Error(message), { code });
}

function fingerprint({ plan, previewId }: Submit) {
  return hash({ plan, previewId });
}

// One workspace writer owns this journal. Keys live as long as the workspace.
// Only job.get exposes solve plans. An executor resolves after verified publication.
export function researchJobs(
  directory: string,
  execute: (
    input: Submit,
    jobId: string,
    signal: AbortSignal,
  ) => Promise<Result>,
  recover?: (jobId: string, plan?: SolvePlan) => Result | undefined,
) {
  mkdirSync(directory, { recursive: true });
  const path = join(directory, "research-jobs.jsonl");
  const jobs = new Map<string, ResearchJob>();
  const requests = new Map<string, string>();
  const intents = new Map<string, { jobId: string; digest: string }>();
  const queue = new Map<string, Submit>();
  const solves = new Map<string, SolvePlan>();
  const experiments = new Map<string, ExperimentPlan>();
  const paired = new Map<string, { version: "node-lock/2" | typeof experimentVersion; referenceStudyId: string; referencePath: (string | number)[] }>();
  let previous = "research-jobs/1";
  let failure: Error | undefined;
  let closed = false;
  let active: AbortController | undefined;
  let worker: Promise<void> | undefined;

  function apply(event: Event) {
    const { jobId } = event;
    if (event.status === "alias") {
      requests.set(event.requestId, jobId);
    } else if (event.status === "queued") {
      const { input } = event;
      requests.set(input.requestId, jobId);
      intents.set(input.intentId, { jobId, digest: fingerprint(input) });
      queue.set(jobId, input);
      if ("kind" in input.plan && input.plan.kind === "solve")
        solves.set(jobId, structuredClone(input.plan));
      if (!("kind" in input.plan)) {
        const plan=input.plan;
        const version=isExperiment(plan)?experimentVersion:plan.paired?.version;
        if (version) paired.set(jobId, { version, referenceStudyId: plan.studyId, referencePath: plan.path.slice() });
        if (isExperiment(plan)) experiments.set(jobId,structuredClone(plan));
      }
      jobs.set(jobId, { jobId, status: event.status });
    } else {
      queue.delete(jobId);
      jobs.set(jobId, event);
    }
  }

  function commit(event: Event) {
    if (failure) throw failure;
    const checksum = hash([previous, event]);
    try {
      appendFileSync(path, JSON.stringify({ checksum, event }) + "\n", {
        flush: true,
      });
    } catch (error) {
      // A failed flush may still have written bytes. Never append behind an uncertain tail.
      failure = fault("JOB_STORAGE", "研究作业写入失败，请检查存储后重启");
      failure.cause = error;
      throw failure;
    }
    previous = checksum;
    apply(event);
  }

  if (existsSync(path)) {
    let end = 0;
    for (const row of journalRecords(path)) {
      let raw: unknown;
      try {
        raw = JSON.parse(row.line);
      } catch (error) {
        if (row.terminated) throw Error("研究作业日志损坏", { cause: error });
        writeFileSync(path + "." + randomUUID() + ".partial", row.line, {
          flag: "wx",
          flush: true,
        });
        truncateSync(path, end);
        break;
      }
      const { checksum, event } = z
        .strictObject({ checksum: z.string(), event: eventSchema })
        .parse(raw);
      if (checksum !== hash([previous, event]))
        throw Error("研究作业日志校验失败");
      previous = checksum;
      apply(event);
      end = row.end;
      if (!row.terminated) appendFileSync(path, "\n", { flush: true });
    }
  }
  // Both a crash and a lost executor reply can occur after durable publication.
  // Consult the verified receipt bound to this job before writing a terminal status.
  function published(jobId: string): Event | undefined {
    try {
      const result = recover?.(jobId, solves.get(jobId));
      if (result !== undefined)
        return {
          jobId,
          status: "succeeded",
          result: resultSchema.parse(result),
        };
    } catch {
      // Never expose local paths or claim success/cancellation without evidence.
      return {
        jobId,
        status: "interrupted",
        message: "无法核实此作业的发布回执；未自动重试，请检查研究库",
      };
    }
  }

  for (const { jobId, status } of jobs.values()) {
    if (status !== "running" && status !== "cancelling") continue;
    commit(
      published(jobId) ?? {
        jobId,
        status: "interrupted",
        message: "上次运行已中断，未确认研究结果",
      },
    );
  }

  function get(jobId: string): ResearchJob {
    if (failure) throw failure;
    const job = jobs.get(jobId);
    if (!job) throw fault("JOB_NOT_FOUND", "未找到研究作业");
    return structuredClone(job);
  }

  async function drain() {
    for (const [jobId, input] of queue) {
      if (closed || failure) return;
      commit({ jobId, status: "running" });
      active = new AbortController();
      let result: Result;
      try {
        result = await execute(input, jobId, active.signal);
      } catch (error) {
        const publication = published(jobId);
        if (publication) commit(publication);
        else if (jobs.get(jobId)?.status === "cancelling")
          commit({ jobId, status: "cancelled" });
        else if (closed)
          commit({
            jobId,
            status: "interrupted",
            message: "运行时关闭，计算已中断",
          });
        else
          commit({
            jobId,
            status: "failed",
            message: error instanceof Error ? error.message : "计算失败",
            ...publicLockDetail(error),
          });
        continue;
      } finally {
        active = undefined;
      }
      // A cancellation can race the final publication. A verified result wins.
      commit({
        jobId,
        status: "succeeded",
        result: resultSchema.parse(result),
      });
    }
  }

  function schedule() {
    if (closed || failure || worker || !queue.size) return;
    worker = Promise.resolve()
      .then(drain)
      .catch((error: unknown) => {
        failure =
          error instanceof Error
            ? error
            : Error("研究作业调度失败", { cause: error });
      })
      .finally(() => {
        worker = undefined;
        schedule();
      });
  }
  schedule();

  function writable() {
    if (failure) throw failure;
    if (closed) throw fault("JOB_CLOSED", "研究作业已关闭");
  }

  return {
    submit(raw: Submit, onNew?: () => void) {
      writable();
      const input = submission.parse(raw);
      const { requestId, intentId } = input;
      const existing = intents.get(intentId);
      const bound = requests.get(requestId);
      if (
        (bound && bound !== existing?.jobId) ||
        (existing && existing.digest !== fingerprint(input))
      ) {
        throw fault(
          "IDEMPOTENCY_CONFLICT",
          "同一请求或执行意图已绑定其他研究计划",
        );
      }
      if (existing) {
        if (!bound)
          commit({ jobId: existing.jobId, status: "alias", requestId });
        return get(existing.jobId);
      }
      onNew?.();
      const jobId = randomUUID();
      commit({ jobId, status: "queued", input });
      schedule();
      return get(jobId);
    },
    get(jobId: string): ResearchJob & { plan?: SolvePlan; experiment?: ExperimentPlan } {
      const view = get(jobId);
      const experiment=experiments.get(jobId);
      if (experiment) return { ...view, experiment: structuredClone(experiment) };
      const plan = solves.get(jobId);
      return plan ? { ...view, plan: structuredClone(plan) } : view;
    },
    list() {
      if (failure) throw failure;
      return Array.from(jobs.values(), ({ jobId, status }) => ({
        jobId,
        status,
        ...structuredClone(paired.get(jobId)),
      })).reverse();
    },
    cancel(jobId: string) {
      writable();
      const { status } = get(jobId);
      if (status === "queued") commit({ jobId, status: "cancelled" });
      if (status === "running") {
        commit({ jobId, status: "cancelling" });
        active?.abort();
      }
      return get(jobId);
    },
    async close() {
      closed = true;
      active?.abort();
      await worker;
      if (failure) throw failure;
    },
  };
}
