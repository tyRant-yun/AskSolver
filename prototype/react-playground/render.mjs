// Capture the actual bilingual site using the same interactions as the release tests.
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
const result = spawnSync(process.execPath, ["--test", "tests/site/playground-browser.test.mjs"], {
  stdio: "inherit",
  env: { ...process.env, SITE_CAPTURE_DIR: process.env.SITE_CAPTURE_DIR || resolve(".artifacts/react-playground-render") },
});
process.exitCode = result.status ?? 1;
