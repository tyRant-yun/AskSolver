import { projectEnv } from "../project-env.ts";
import { availableParallelism } from "node:os";
export function cpuThreads(
  text = projectEnv("SOLVER_THREADS"),
  available = availableParallelism(),
) {
  const threads =
    text === undefined
      ? Math.min(16, Math.max(1, available - 2))
      : /^\d+$/.test(text)
        ? Number(text)
        : NaN;
  if (!Number.isInteger(threads) || threads < 1 || threads > available)
    throw Error(
      `ASKSOLVER_SOLVER_THREADS must be an integer in 1..${available}; use 1 for single-thread execution`,
    );
  return threads;
}
