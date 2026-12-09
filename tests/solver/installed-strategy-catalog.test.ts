import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { studyPreflopPackage } from "../../runtime/strategy-library/installed-catalog.ts";

test("study resolves the selected installed package independently of Bot; missing version stays explicit", () => {
  const directory = mkdtempSync(join(tmpdir(), "riverline-catalog-"));
  try {
    const file = join(directory, "installation.json");
    const catalog = {
      schema: "riverline-strategy-installation/1",
      studyPreflop: { id: "local-source", version: "1" },
      packages: [
        {
          id: "local-source",
          version: "1",
          format: "riverline-hu-blueprint/1",
          directory: "packs/source",
        },
      ],
    };
    writeFileSync(file, JSON.stringify(catalog));
    assert.equal(
      studyPreflopPackage(file).directory,
      join(directory, "packs/source"),
    );
    catalog.studyPreflop.version = "2";
    writeFileSync(file, JSON.stringify(catalog));
    assert.throws(() => studyPreflopPackage(file), /local-source@2/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
