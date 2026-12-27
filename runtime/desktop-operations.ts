import { setTimeout as delay } from "node:timers/promises";
import type {
  RootAction,
  RootState,
} from "../contracts/solver/policy-evaluation.ts";
import type { DesktopPlatform } from "./desktop-platform.ts";
import type { PracticeStudies } from "./game/practice-study.ts";

// Keep admission inside the hand service's own serialization and permission
// checks. A private deal or review can never join another hand's read.
export function scheduledPractice(
  platform: DesktopPlatform,
  studies: PracticeStudies,
): PracticeStudies {
  const plan = { kind: "practice", priority: "interactive" } as const;
  return {
    list: (...args) => studies.list(...args),
    load: (...args) => platform.run(plan, () => studies.load(...args)),
    play: (...args) => platform.run(plan, () => studies.play(...args)),
    atStreetStart: (...args) => platform.run(plan, () => studies.atStreetStart(...args)),
    canRestore: (study) => studies.canRestore(study),
    restore: (study) => studies.restore(study),
    riverTopics: (review, signal) =>
      platform.run({ ...plan, signal, interruptible: true }, (s) =>
        studies.riverTopics(review, s),
      ),
    review: (root, node, own, action, signal, includeValues) =>
      platform.run({ ...plan, signal, interruptible: true }, (s) =>
        studies.review(root, node, own, action, s, includeValues),
      ),
  };
}

type ReadRoot = (id: string, action: RootAction) => Promise<RootState>;
type Watch = {
  reply: Promise<RootState>;
  pending: AbortController;
  started: boolean;
  state?: RootState;
  wake: AbortController;
};
function active(s: RootState) {
  return (
    s.status === "running" || s.status === "queued" || s.status === "paused"
  );
}

// The existing native reader owns pause/resume, cancellation and publication.
// Its first acknowledgement is not a completion receipt. Watch that exact job
// without extending reader cache lifetimes or reattaching a closed study.
export function desktopRootTasks(
  platform: DesktopPlatform,
  read: ReadRoot,
): ReadRoot {
  const current = new Map<string, Watch>();
  function observe(w: Watch, s: RootState) {
    const previous = w.state;
    if (previous && !active(previous)) return;
    if (
      previous &&
      (previous.jobId !== s.jobId ||
        previous.archiveSha256 !== s.archiveSha256 ||
        previous.evaluatorSha256 !== s.evaluatorSha256)
    ) {
      w.state = {
        ...previous,
        status: "evicted",
        error: "POLICY_VALUE_EVICTED",
      };
    } else w.state = s;
    if (!active(w.state)) w.wake.abort();
  }
  function start(id: string) {
    let accept!: (state: RootState) => void, fail!: (error: unknown) => void;
    const w: Watch = {
      reply: new Promise<RootState>((resolve, reject) => {
        accept = resolve;
        fail = reject;
      }),
      pending: new AbortController(),
      started: false,
      wake: new AbortController(),
    };
    current.set(id, w);
    const forget = () => {
      if (current.get(id) === w) current.delete(id);
    };
    void platform
      .run<RootState>(
        {
          kind: "values",
          priority: "background",
          signal: w.pending.signal,
          outcome: (s) =>
            s.status === "complete"
              ? { status: "succeeded" }
              : s.status === "cancelled"
                ? { status: "cancelled" }
                : {
                    status: "failed",
                    reason:
                      s.error ??
                      (s.status === "evicted"
                        ? "POLICY_VALUE_EVICTED"
                        : "POLICY_VALUE_UNAVAILABLE"),
                  },
        },
        async (signal) => {
          w.started = true;
          const state = await read(id, "start-root");
          observe(w, state);
          accept(state);
          const closed = AbortSignal.any([signal, w.wake.signal]);
          while (!closed.aborted) {
            try {
              await delay(800, undefined, { signal: closed, ref: false });
            } catch (error) {
              if (!closed.aborted) throw error;
            }
            if (!closed.aborted) observe(w, await read(id, "status"));
          }
          signal.throwIfAborted();
          return w.state!;
        },
      )
      .then(forget, (error) => {
        forget();
        fail(error);
      });
    return w.reply;
  }
  return async (id, action) => {
    const w = current.get(id);
    if (action === "start-root") {
      if (!w) return start(id);
      if (!w.state) return w.reply;
      const state = await read(id, "status");
      observe(w, state);
      if (active(state) || state.status === "complete") return state;
      const replacement = current.get(id);
      return replacement && replacement !== w ? replacement.reply : start(id);
    }
    // A cold hybrid reader can still be opening. Control only this
    // subscription, never a replacement that wins the race to start.
    if (w && !w.state && action !== "status") {
      if (!w.started && action === "cancel") {
        w.pending.abort();
        return read(id, "status");
      }
      await w.reply;
      if (current.get(id) !== w) return read(id, "status");
    }
    const state = await read(id, action);
    if (w?.state) observe(w, state);
    return state;
  };
}
