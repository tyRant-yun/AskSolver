// Print a candidate pin from tracked Solver bytes. Never select a moving branch.
import { resolve } from "node:path";
import { readFileSync, writeFileSync } from "node:fs";
import { studySources } from "./stage-resident.mjs";
import { residentPinCandidate } from "./resident-pin-update.mjs";

const [source, revision, option] = process.argv.slice(2);
if (!source || !revision || process.argv.length > 5 || (option && option !== "--write"))
  throw Error("Usage: node desktop/pin-resident.mjs <solver-checkout> <40-hex-commit> [--write]");
const pin = new URL("../contracts/solver/resident-worker.json", import.meta.url);
const current = JSON.parse(readFileSync(pin, "utf8"));
const { digest, files } = studySources(resolve(source), revision);
const candidate = residentPinCandidate(current, revision, digest, files);
const json = JSON.stringify(candidate, null, 2) + "\n";
if (option === "--write")
  writeFileSync(pin, json);
process.stdout.write(json);
