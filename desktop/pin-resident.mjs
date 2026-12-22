// Print a candidate pin from tracked Solver bytes. Never select a moving branch.
import { resolve } from "node:path";
import { writeFileSync } from "node:fs";
import { studySources } from "./stage-resident.mjs";

const [source, revision, option] = process.argv.slice(2);
if (!source || !revision || process.argv.length > 5 || (option && option !== "--write"))
  throw Error("Usage: node desktop/pin-resident.mjs <solver-checkout> <40-hex-commit> [--write]");
const { digest, files } = studySources(resolve(source), revision);
if (!["study/stream.py", "study/policy_codec.hpp", "cuda/worker/worker.py"]
  .every((path) => files.some((file) => file.path === path)))
  throw Error("Incomplete Solver sources");
const json = JSON.stringify({
  mainlineWorkerSource: revision, residentEvaluationSourceSha256: digest,
}, null, 2) + "\n";
if (option === "--write")
  writeFileSync(new URL("../contracts/solver/resident-worker.json", import.meta.url), json);
process.stdout.write(json);
