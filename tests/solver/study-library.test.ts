import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AnalysisService } from "../../runtime/service.ts";
import { DiskStore } from "../../runtime/store.ts";
import { validateRealState } from "../../runtime/analysis/real-validation.ts";
import type { StudyRecord } from "../../src/modules/analysis/study-library.ts";

test("independent study: named drafts restart without a hand; conflict, corrupt and missing references fail", async () => {
  const directory = mkdtempSync(join(tmpdir(), "riverline-study-"));
  let service = new AnalysisService(new DiskStore(directory, "local"));
  const raw = (tool: string, data: Record<string, unknown> = {}) =>
    service.executeAsync(tool, {
      workspaceId: "local",
      expectedRevision: service.state.revision,
      requestId: crypto.randomUUID(),
      ...data,
    });
  try {
    const saved = await raw("real_study_save", {
      name: "独立小范围",
      input: { draft: { name: "独立小范围", oop: "AcAd:37.125" } },
    });
    assert(saved.ok, JSON.stringify(saved));
    const record = saved.data as StudyRecord;
    assert(!("origin" in record));
    validateRealState(service.state);
    service.close();
    service = new AnalysisService(new DiskStore(directory, "local"));
    const restored = await raw("real_study_get", { studyId: record.id });
    assert(restored.ok);
    assert.deepEqual(restored.data, JSON.parse(JSON.stringify(record)));
    const changed = await raw("real_study_save", {
      studyId: record.id,
      studyVersion: 1,
      name: "改名",
      input: record.input,
    });
    assert(changed.ok);
    const conflict = await raw("real_study_save", {
      studyId: record.id,
      studyVersion: 1,
      name: "旧标签页",
      input: record.input,
    });
    assert.equal(!conflict.ok && conflict.code, "RESEARCH_CONFLICT");
    const missing = await raw("real_study_save", {
      name: "坏引用",
      input: {
        draft: {},
        caseRef: { id: "missing", version: 1, contentHash: "a".repeat(64) },
      },
    });
    assert.equal(missing.ok, false);
    const corrupt = structuredClone(service.state);
    corrupt.real!.studies![record.id].workspaceId = "other";
    assert.throws(() => validateRealState(corrupt), /工作区/);
    const wrongId = structuredClone(service.state);
    wrongId.real!.studies![record.id].id = "other";
    assert.throws(() => validateRealState(wrongId), /身份/);
    const legacy = structuredClone(service.state);
    delete legacy.real!.studies;
    validateRealState(legacy);
    const list = await raw("real_study_list");
    assert(list.ok);
    assert.equal((list.data as { total: number }).total, 1);
  } finally {
    service.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
