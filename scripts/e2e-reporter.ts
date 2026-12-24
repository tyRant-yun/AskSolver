import type { Reporter, FullResult, Suite } from "@playwright/test/reporter";
import { writeFileSync } from "node:fs";
import { classifyJourneyTest } from "./e2e-plan.ts";
export default class EvidenceReporter implements Reporter {
  private suite?: Suite;
  onBegin(_config: unknown, suite: Suite) {
    this.suite = suite;
  }
  onEnd(result: FullResult) {
    const output = process.env.RIVERLINE_E2E_RESULT;
    if (!output) return;
    const tests =
      this.suite?.allTests().map((t) => ({
        id: t.id,
        title: t.titlePath().filter(Boolean).join(" > "),
        titlePath: t.titlePath(),
        expectedStatus: t.expectedStatus,
        outcome: t.outcome(),
        annotations: t.annotations,
        results: t.results.map((r) => ({
          status: r.status,
          duration: r.duration,
          errors: r.errors.map((e) => e.message),
        })),
      })) ?? [];
    const count = (outcome: string) =>
      tests.filter((t) => classifyJourneyTest(t) === outcome).length;
    writeFileSync(
      output,
      JSON.stringify(
        {
          status: result.status,
          passed: count("passed"),
          failed: count("failed"),
          skipped: count("skipped"),
          flaky: count("flaky"),
          tests,
        },
        null,
        2,
      ) + "\n",
    );
  }
}
