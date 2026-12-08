import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  listStudySources,
  queryStudySource,
} from "../../runtime/analysis/study-sources.ts";

test("study source faults: missing/corrupt files fail explicitly and leave the source library readable", async () => {
  const directory = mkdtempSync(join(tmpdir(), "riverline-source-fault-"));
  const binary = resolve(
    "engines/postflop/target/release/riverline-solver.exe",
  );
  const definition = {
    id: "fault-only",
    name: "仅损坏门，不是真实来源",
    path: join(directory, "missing.cfr"),
    sha256: "2ee5511cefb6fd95023a569aaec25b8abc54095c3ecbf96238665dd6619f1e57",
    bytes: 78893454,
  };
  const query = {
    sourceId: definition.id,
    path: [0],
    combo: "AhAs",
    childStart: 0,
  };
  try {
    assert.equal(listStudySources([definition])[0].status, "missing");
    await assert.rejects(
      queryStudySource(binary, directory, query, [definition]),
      /原件缺失/,
    );
    writeFileSync(definition.path, Buffer.alloc(128));
    assert.equal(
      listStudySources([definition])[0].status,
      "present-unverified",
    );
    await assert.rejects(
      queryStudySource(binary, directory, query, [definition]),
      /ARTIFACT_INCOMPLETE/,
    );
    assert.equal(
      listStudySources()[0].id,
      "cfr-old-100bb-limp",
      "fault assets never enter the real allowlist",
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
