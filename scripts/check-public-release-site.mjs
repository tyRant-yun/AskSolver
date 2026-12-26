// Offline verification of a GitHub REST /releases/latest response saved separately.
// Run from the repo root: gh api repos/tyRant-yun/AskSolver/releases/latest > latest-release.json
// node scripts/check-public-release-site.mjs latest-release.json
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { release } from "./site/content.mjs";
import { verifyAssets } from "./check-published-site.mjs";

assert(process.argv.length === 3, "Supply GitHub releases/latest JSON from the official API");
verifyAssets(JSON.parse(readFileSync(process.argv[2], "utf8")), release);
console.log("Verified attachment metadata only. Online readback also checks SHA256.txt.");
