/** Explicit read-only/dry-run CLI: no engine, device probe, training or library writes. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  persistBatchPlan,
  reopenBatchPlan,
} from "../runtime/analysis/flop-batch-library.ts";

const [operation, input, directory, ...unused] = process.argv.slice(2);
try {
  if (
    !input ||
    unused.length ||
    (operation === "plan" ? !directory : operation !== "inspect" || directory)
  )
    throw Error(
      "Usage: node --import tsx scripts/flop-batch-plan.ts plan RECIPE.json PLAN_DIRECTORY | inspect PLAN.json",
    );
  const plan =
    operation === "plan"
      ? persistBatchPlan(
          resolve(directory),
          JSON.parse(readFileSync(input, "utf8")),
        )
      : { path: resolve(input), plan: reopenBatchPlan(resolve(input)) };
  const counts = plan.plan.rows.reduce<Record<string, number>>((out, r) => {
    out[r.status] = (out[r.status] ?? 0) + 1;
    return out;
  }, {});
  console.log(
    JSON.stringify(
      {
        path: plan.path,
        id: plan.plan.planId,
        execution: plan.plan.execution,
        counts,
        coverage: plan.plan.coverage,
      },
      null,
      2,
    ),
  );
} catch (cause) {
  console.error(cause instanceof Error ? cause.message : "Plan failed");
  process.exitCode = 1;
}
