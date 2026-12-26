// Bundle only the actual server and acceptance driver against the two scratch
// contracts. The release launcher, UI and installed profiles are never touched.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { build } from "esbuild";

export async function runSessions(work, samples, pin) {
  const root = join(work, "payload");
  const adapter = join(root, "compact-entry.py");
  copyFileSync(join(import.meta.dirname, "compact-entry.py"), adapter);
  const compact = { root, pin, adapter: createHash("sha256").update(readFileSync(adapter)).digest("hex") };
  const directory = join(work, "profile");
  mkdirSync(directory);
  const fixtures = samples.slice(0, 2).map((dir, i) => {
    const backend = ["cpu", "gpu"][i];
    const copy = join(work, backend);
    mkdirSync(copy);
    for (const name of ["policy.rls", "policy.json", "full.rls", "full.json"])
      copyFileSync(join(dir, name), join(copy, name));
    return copy;
  });
  const wide = samples[2] && join(work, "wide");
  if (wide) {
    mkdirSync(wide);
    for (const name of ["policy.rls", "freeze-receipt.json"])
      copyFileSync(join(samples[2], name), join(wide, name));
  }
  writeFileSync(join(work, "session.json"), JSON.stringify({ compact, directory, fixtures, wide }));
  // Startup metadata mirrored from build-cpu-assets.mjs (original runtime).
  for (const path of ["components.lock.json", "config/practical-policy.json", "config/solver-policy.json",
    "engines/bot/source.json", "engines/rules/helper.py"]) {
    mkdirSync(dirname(join(work, path)), { recursive: true });
    copyFileSync(join(import.meta.dirname, "..", path), join(work, path));
  }
  const outfile = join(work, "test-policy-session.mjs");
  await build({
    entryPoints: [join(import.meta.dirname, "test-policy-session.mjs")],
    bundle: true, platform: "node", format: "esm", target: "node24", outfile,
    banner: { js: 'import {createRequire} from "node:module"; const require=createRequire(import.meta.url);' },
    plugins: [{
      name: "candidate-contracts",
      setup(api) {
        api.onResolve({ filter: /\/(compact|resident)-worker\.json$/ }, args =>
          ({ path: join(work, "contracts/solver", basename(args.path)) }));
      },
    }],
  });

  const env = Object.fromEntries(Object.entries(process.env).filter(
    ([key]) => !/^(ASKSOLVER_|RIVERLINE_|PYTHON|NODE_OPTIONS$|PATH$)/i.test(key)));
  env.PATH = join(process.env.SystemRoot, "System32");
  // A switched archive must never reuse the previous archive's lazy values.
  execFileSync(join(root, "compact/python/python.exe"), ["-I", "-B", "-c", `
import json, sys
from pathlib import Path
sys.path.insert(0, sys.argv[1])
from study.policy_archive import open_policy
from study.policy_views import PolicyMetrics, metric_query
from study.policy_equity import PolicyEquity, equity_query
def opened(folder):
    d = Path(folder)
    return open_policy(d/"policy.rls", json.loads((d/"policy.json").read_bytes())["manifestSha256"])
with opened(sys.argv[2]) as a, opened(sys.argv[3]) as b:
    for cache, query in [(PolicyMetrics(a), metric_query), (PolicyEquity(a), equity_query)]:
        try:
            query(b, cache, [], 0)
        except ValueError as error:
            if "archive mismatch" not in str(error):
                raise
        else:
            raise RuntimeError("Cross-archive projection accepted")
`, join(root, "compact/solver"), ...fixtures], { env, cwd: work, windowsHide: true, timeout: 30000 });
  const sessions = [];
  for (const phase of ["interrupt", "recover", "cold-equity", "cold-root", ...(wide ? ["wide"] : [])]) {
    const child = spawnSync(process.execPath, [outfile, phase], {
      cwd: work, env, encoding: "utf8", windowsHide: true, timeout: 90000,
    });
    if (child.error) throw child.error;
    if (phase === "interrupt") {
      assert.notEqual(child.status, 0, child.stderr);
      assert.ok(existsSync(join(work, "checkpoint")), child.stderr);
      assert.equal(readFileSync(join(work, "checkpoint"), "utf8"), "after-archive");
    } else {
      assert.equal(child.status, 0, phase + ": " + child.stderr);
      sessions.push(JSON.parse(readFileSync(join(work, phase + ".json"), "utf8")));
    }
  }
  return { rejectedCrossArchive: ["ev", "equity"], sessions };
}
