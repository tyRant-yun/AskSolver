import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import {
  sourceGuide,
  sourceNoticeFiles,
  stageSourceNotices,
  verifySourceNotices,
} from "../../desktop/source-license.mjs";

const product = resolve(".");
const json = (file) => JSON.parse(readFileSync(join(product, file), "utf8"));
const lock = json("components.lock.json");
const cpu = json("contracts/solver/compact-worker.json");
const gpu = json("contracts/solver/resident-worker.json");
const build = "a".repeat(40);
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "asksolver-source-notice-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = (path, value) => {
    const dest = join(dir, path);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, JSON.stringify(value));
  };
  file("dist/build.json", { productVersion: json("package.json").version, productCommit: build });
  file("components.lock.json", lock);
  mkdirSync(join(dir, "engines/bot"), { recursive: true });
  copyFileSync(join(product, "engines/bot/source.json"), join(dir, "engines/bot/source.json"));
  file("compact/manifest.json", { sourceCommit: cpu.sourceCommit, studySourceCommit: gpu.mainlineWorkerSource });
  file("native/solver-manifest.json", { solverCommit: lock.components.solver.commit,
    upstreamCommit: "9d1509fe5077d019825f833eed04b16d342dfda1" });
  file("gpu/resident-manifest.json", { sourceCommit: gpu.mainlineWorkerSource });
  mkdirSync(join(dir, "study-runtime"));
  mkdirSync(join(dir, "skills/asksolver-research"), { recursive: true });
  copyFileSync(join(product, "skills/asksolver-research/LICENSE"), join(dir, "skills/asksolver-research/LICENSE"));
  return { dir, file };
}

test("standard AGPL text is verbatim and every release notice binds the actual source pins", (t) => {
  const { dir } = fixture(t);
  const license = readFileSync(join(product, "LICENSE"));
  assert.equal(createHash("sha256").update(license).digest("hex"), "8486a10c4393cee1c25392769ddd3b2d6c242d6ec7928e1414efff7dfb2f07ef");
  assert.equal(json("package.json").license, "AGPL-3.0-or-later");
  assert.equal(json("package-lock.json").packages[""].license, "AGPL-3.0-or-later");
  stageSourceNotices(dir, product);
  verifySourceNotices(dir, product);
  for (const name of sourceNoticeFiles) assert.ok(readFileSync(join(dir, name)).length > 0);
  const guide = readFileSync(join(dir, "CORRESPONDING-SOURCE.md"), "utf8");
  for (const revision of [build, cpu.sourceCommit, gpu.mainlineWorkerSource, lock.components.solver.commit])
    assert.ok(guide.includes("/tree/" + revision) && guide.includes("/archive/" + revision + ".zip"));
  assert.ok(guide.includes("/blob/" + build + "/desktop/pack-compact-trial.ps1"));
  assert.ok(guide.includes("native/postflop-source.zip"));
  assert.ok(!guide.includes("/tree/main"));
});

test("stale source notices, wrong component pins, or altered licenses cannot pass the packager", (t) => {
  const { dir, file } = fixture(t);
  stageSourceNotices(dir, product);
  writeFileSync(join(dir, "CORRESPONDING-SOURCE.md"), "stale source");
  assert.throws(() => verifySourceNotices(dir, product), /Corresponding Source/);
  writeFileSync(join(dir, "CORRESPONDING-SOURCE.md"), sourceGuide(dir, product));
  file("compact/manifest.json", { sourceCommit: "b".repeat(40) });
  assert.throws(() => verifySourceNotices(dir, product), /component pins/);
  file("compact/manifest.json", { sourceCommit: cpu.sourceCommit, studySourceCommit: gpu.mainlineWorkerSource });
  file("gpu/resident-manifest.json", { sourceCommit: "b".repeat(40) });
  assert.throws(() => verifySourceNotices(dir, product), /GPU component pin/);
  file("gpu/resident-manifest.json", { sourceCommit: gpu.mainlineWorkerSource });
  writeFileSync(join(dir, "LICENSE"), "altered");
  assert.throws(() => verifySourceNotices(dir, product), /license notice/);
});

test("packaging rejects missing or substituted Bot startup metadata after staging", t => {
  const { dir } = fixture(t);
  stageSourceNotices(dir, product);
  const path = join(dir, "engines/bot/source.json");
  const raw = readFileSync(path, "utf8");
  const altered = raw.replace("riverline-bot/1", "riverline-bot/2");
  assert.notEqual(altered, raw);
  writeFileSync(path, altered);
  assert.throws(() => verifySourceNotices(dir, product), /Bot metadata/);
  rmSync(path);
  assert.throws(() => verifySourceNotices(dir, product), /Bot metadata/);
});

test("source guide rejects an old compact-reader bundle even if CPU pin matches", t => {
  const {dir,file}=fixture(t); file("compact/manifest.json",{sourceCommit:cpu.sourceCommit});
  assert.throws(()=>sourceGuide(dir, product), /component pins/);
});

test("optional original coach artwork is separately licensed and must include its notice", (t) => {
  const {dir} = fixture(t);
  stageSourceNotices(dir, product);
  const art = join(dir, "dist/coach-skins");
  mkdirSync(art);
  for (const [name, expected] of [
    ["deepseek-whale.png", "6680ddbbe386df633afc826ddd7b274e862f6a0f"],
    ["gpt-dragon.png", "97d2083e47ee4904f7c2271414cab0fbcdb29243"],
  ]) {
    const bytes = readFileSync(join(product, "public/coach-skins", name));
    const blob = createHash("sha1").update("blob " + bytes.length + "\0").update(bytes).digest("hex");
    assert.equal(blob, expected);
    writeFileSync(join(art, name), bytes);
  }
  assert.throws(() => verifySourceNotices(dir, product), /optional coach artwork or license notice/);
  copyFileSync(join(product, "public/coach-skins/NOTICE.txt"), join(art, "NOTICE.txt"));
  verifySourceNotices(dir, product);
  assert.equal(json("package.json").license, "AGPL-3.0-or-later");
  writeFileSync(join(art,"gpt-dragon.png"), "changed");
  assert.throws(() => verifySourceNotices(dir, product), /optional coach artwork or license notice/);
});
