import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { z } from "zod";
import {
  adjudicate,
  assessMachine,
  manualRubric,
  sequence,
  preparation,
  type Observation,
  type Scenario,
} from "./coach-evaluation.ts";

const [result, reviewOne, reviewTwo] = process.argv.slice(2);
if (!result || !reviewOne || !reviewTwo)
  throw Error(
    "Usage: node --import tsx tests/solver/coach-eval-score.mts <evaluation.json> <reviewer-1.json> <reviewer-2.json>",
  );
const bytes = readFileSync(result),
  digest = createHash("sha256").update(bytes).digest("hex");
const run = JSON.parse(bytes.toString("utf8"));
const reviewSchema = z.strictObject({
  evaluationSha256: z.string().regex(/^[0-9a-f]{64}$/),
  reviews: z.record(z.string(), manualRubric),
});
const sheets = [reviewOne, reviewTwo].map((path) =>
  reviewSchema.parse(JSON.parse(readFileSync(path, "utf8"))),
);
if (sheets.some((s) => s.evaluationSha256 !== digest))
  throw Error(
    "Review must bind to the exact frozen evaluation SHA256: " + digest,
  );
if (
  !Array.isArray(run.rounds) ||
  !Array.isArray(run.plan) ||
  new Set(run.plan).size !== run.plan.length
)
  throw Error("Invalid run manifest");
const fullSuite =
  JSON.stringify(run.plan) === JSON.stringify(sequence.map((s) => s.step));
const single =
  run.plan.length === 1 &&
  run.plan[0] === "single" &&
  run.rounds.length === 1 &&
  ["single", "conditional"].includes(
    preparation[run.rounds[0].scenario.caseId]?.mode,
  );
if (!fullSuite && !single)
  throw Error(
    "Run plan does not match the published sequence or an explicitly prepared standalone case",
  );
const grades = run.rounds.map(
  (r: { scenario: Scenario; observation: Observation }) => {
    const target =
      sequence.find(
        (s) => s.step === r.scenario.step && s.caseId === r.scenario.caseId,
      ) ?? r.scenario;
    // Recompute from the retained observation, not from an editable claimed pass.
    const assessed = assessMachine(target, r.observation);
    const reviews = sheets.flatMap((sheet) =>
      sheet.reviews[target.step] ? [sheet.reviews[target.step]] : [],
    );
    return {
      step: target.step,
      caseId: target.caseId,
      machine: assessed,
      grade: adjudicate(
        run.mode === "live" ? "live" : "scripted",
        assessed,
        reviews,
      ),
    };
  },
);
const complete =
  run.completed === true &&
  grades.length === run.plan.length &&
  grades.every((g: { step: string }, i: number) => g.step === run.plan[i]) &&
  run.browserErrors?.length === 0 &&
  run.requestBudget?.denied === 0;
console.log(
  JSON.stringify(
    {
      evaluationSha256: digest,
      complete,
      overall:
        run.mode !== "live"
          ? "scripted-not-model-quality"
          : !complete
            ? "incomplete"
            : grades.every((g: { grade: string }) => g.grade === "pass")
              ? fullSuite
                ? "pass"
                : "single-case-pass-not-suite"
              : "not-certified",
      grades,
    },
    null,
    2,
  ),
);
