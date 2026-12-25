import type {
  LatencyPhase,
  LatencyStatus,
  ResearchLatency,
} from "../../contracts/research-latency.ts";
import type { Usage } from "./turn-budget.ts";
import { infraCounters, type InfraCounters } from "./infra-counters.ts";

/** A per-turn monotonic timeline. Only numeric timings, fixed phase labels and public usage. */
export function turnLatency(clock = () => performance.now()) {
  const start = clock();
  const elapsed = () => Math.max(0, Math.round(clock() - start));
  const phases: ResearchLatency["phases"] = [];
  const requests: ResearchLatency["requests"] = [];
  let infra: InfraCounters = {};
  const pending = new Map<number, (status: LatencyStatus) => void>();
  let spanId = 0,
    callId = 0,
    omittedPhases = 0;
  function begin(
    phase: LatencyPhase,
    operation?: string,
    requestId?: number,
    displayId?: string,
  ) {
    const id = ++spanId,
      startMs = elapsed();
    let ended = false;
    const finish = (status: LatencyStatus = "ok") => {
      if (ended) return;
      ended = true;
      pending.delete(id);
      if (phases.length >= 192 || id > 512) {
        omittedPhases++;
        return;
      }
      phases.push({
        id,
        phase,
        ...(operation && /^[a-zA-Z.]{1,40}$/.test(operation)
          ? { operation }
          : {}),
        ...(requestId ? { requestId } : {}),
        ...(displayId ? { displayId } : {}),
        startMs,
        endMs: elapsed(),
        status,
      });
    };
    pending.set(id, finish);
    return finish;
  }
  function beginProvider(synthesis = false) {
    const id = ++callId,
      startMs = elapsed();
    let ended = false;
    const marks: Partial<
      Pick<
        ResearchLatency["requests"][number],
        "headersMs" | "firstFrameMs" | "firstPublicTextMs" | "firstDraftMs"
      >
    > = {};
    let transport: "sse" | "json" | undefined;
    return {
      id,
      mark(name: keyof typeof marks) {
        if (!ended && marks[name] === undefined) marks[name] = elapsed();
      },
      transport(value: "sse" | "json") {
        transport = value;
      },
      finish(status: LatencyStatus, usage?: Usage) {
        if (ended) return;
        ended = true;
        requests.push({
          id,
          phase: synthesis ? "synthesis" : "model",
          startMs,
          ...marks,
          endMs: elapsed(),
          status,
          ...(transport ? { transport } : {}),
          usage: {
            input: usage?.input ?? null,
            completion: usage?.completion ?? null,
            reasoning: usage?.reasoning ?? null,
            cacheHit: usage?.cacheHit ?? null,
            cacheMiss: usage?.cacheMiss ?? null,
          },
        });
      },
    };
  }
  return {
    begin,
    beginProvider,
    // Keep private operational counters separate from the strict v1 public
    // timeline/notebook. A caller may emit the numeric snapshot to opt-in trace.
    recordInfra(value: InfraCounters) {
      infra = { ...infra, ...infraCounters(value) };
    },
    infraSnapshot: () => ({ ...infra }),
    snapshot: (failure?: "error" | "cancelled"): ResearchLatency => {
      if (failure) for (const finish of [...pending.values()]) finish(failure);
      return {
        version: 1,
        elapsedMs: elapsed(),
        phases: [...phases].sort((a, b) => a.id - b.id),
        requests: [...requests],
        omittedPhases,
      };
    },
  };
}
export type TurnLatency = ReturnType<typeof turnLatency>;
