// Product-observed wall times, not native kernel timings or an ETA.
// A bounded phase set prevents arbitrary worker events from becoming diagnostics.
const phases = new Set([
  "planning",
  "plan",
  "importing",
  "running",
  "quality",
  "iteration",
  "check",
  "freezing",
  "encoding",
  "saving",
  "verifying",
  "replaying",
  "readback",
  "publishing",
]);

export function compactPhaseClock(now = () => performance.now()) {
  let id: string | undefined,
    phase: string | undefined,
    started = 0;
  let totals: Record<string, number> = {};
  return {
    observe(job: string | undefined, next: string) {
      if (!job) return;
      const time = now();
      if (id !== job) {
        id = job;
        phase = undefined;
        totals = {};
      }
      if (phase === next) return;
      if (phase !== undefined && phases.has(phase))
        totals[phase] = (totals[phase] ?? 0) + Math.max(0, time - started);
      phase = next;
      started = time;
    },
    currentElapsed(job: string) {
      return id === job && phase !== undefined && phases.has(phase)
        ? Math.max(0, now() - started)
        : undefined;
    },
    seconds(job: string) {
      return id === job
        ? Object.fromEntries(
            Object.entries(totals).map(([key, ms]) => [
              key,
              Number((ms / 1000).toFixed(6)),
            ]),
          )
        : {};
    },
  };
}
