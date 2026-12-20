import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { readStudyConfig } from "../../runtime/engines/offline-study-reader.ts";
import { startRuntime } from "../../runtime/server.ts";
import { buildOfflineRangeDetails } from "../../src/modules/analysis/offline-range-details.ts";

const near = (a: number, b: number, tolerance = 1e-6) =>
  assert.ok(Math.abs(a - b) < tolerance);
const directory = mkdtempSync(join(tmpdir(), "offline-study-"));

test("real W4 subtree and full archive through the product catalog, ranges and physical deals", async () => {
  const file = process.env.RIVERLINE_STUDY_CONFIG;
  assert.ok(
    file,
    "Provide the trusted W4 config (subtree, full archive, locked archive)",
  );
  const config = readStudyConfig(file);
  const [subtree, full, locked] = config.archives;
  const key = "study-" + full.manifestSha256;
  const invalid = { ...subtree, manifestSha256: "0".repeat(64) };
  const studyConfig = join(directory, "library.json");
  writeFileSync(
    studyConfig,
    JSON.stringify({ ...config, archives: [subtree, invalid, full, locked] }),
  );
  const path = "0.0.0.0.0.2";
  const app = startRuntime({ port: 0, directory, studyConfig });
  try {
    await once(app.server, "listening");
    const address = app.server.address();
    assert.ok(address && typeof address !== "string");
    const route =
      "http://127.0.0.1:" + address.port + "/api/analysis/offline-turn";
    const get = (query: string, subpath = "") =>
      fetch(route + subpath + "?profile=solutions" + query);
    const catalog = await (await get("")).json();
    assert.deepEqual(
      catalog.entries.map((e: { key: string }) => e.key),
      [
        "study-" + subtree.manifestSha256,
        key,
        "study-" + locked.manifestSha256,
      ],
    );
    assert.equal(catalog.skipped, 1);
    assert.deepEqual(
      catalog.entries.map((e: { hasNodeLock: boolean }) => e.hasNodeLock),
      [false, false, true],
    );
    const lockedView = await app.service.real.offlineStudies.view(
      "study-" + locked.manifestSha256,
      "1",
      1,
    );
    const lock = lockedView.study.nodeLock;
    assert.ok(lock && lock.lockedRows === 906);
    assert.ok(
      lock.restricted.halfNashConvPctPot < lock.unlocked.halfNashConvPctPot,
    );
    near(lock.targets[0].target - lock.targets[0].reference, 0.1);
    near(lock.targets[0].achieved!, lockedView.menu[0].frequency!);
    assert.ok(!JSON.stringify(catalog).includes(subtree.archive));
    assert.equal(
      (await get("&board=study-" + invalid.manifestSha256)).ok,
      false,
    );
    const endpoint = "&board=" + key;
    assert.equal((await get(endpoint + "&path=0.0.50")).status, 400);
    assert.equal((await get(endpoint + "&player=2")).status, 400);
    assert.equal((await get(endpoint + "&combo=AcAc")).status, 400);

    const views = app.service.real.offlineStudies;
    const [left, right, reference] = await Promise.all([
      views.view(key, path, 0),
      views.view(key, path, 1),
      views.view("study-" + subtree.manifestSha256, "", 0),
    ]);
    assert.deepEqual(left.study.path, [0, 0, "2d", 0, 0, "3c"]);
    assert.deepEqual(left.publicBoard, reference.publicBoard);
    assert.deepEqual(left.stacksBb, [90, 90]);
    assert.equal(reference.stacksBb, null);
    assert.equal(left.menu[1].action, "Bet(1500)");
    near(left.menu[1].frequency!, reference.menu[1].frequency!, 1e-10);
    const details = buildOfflineRangeDetails([left, right]);
    assert.equal(details.evAvailable, true);
    near(details.seats[0].meanEquity!, reference.study.equity[0]!);
    near(details.seats[1].meanEquity!, reference.study.equity[1]!);
    const inactive = right.rows.find((r) => r.compatibleMass > 0)!;
    assert.equal(inactive.availability, "not-actor");
    assert.equal(inactive.actionEvBb, null);
    assert.ok(inactive.evBb !== null);
    const dead = left.blockedRows[0];
    assert.equal(dead.availability, "dead");
    assert.equal(dead.actionEvBb, null);
    assert.equal(dead.evBb, null);
    const known = reference.rows.find((r) => r.compatibleMass > 0)!;
    const reverse = known.combo.slice(2) + known.combo.slice(0, 2);
    const target = endpoint + "&path=" + path + "&player=0";
    const hand = await (await get(target + "&combo=" + reverse)).json();
    assert.equal(hand.rows.length, 1);
    const row = hand.rows[0];
    assert.equal(row.combo, known.combo);
    near(row.evBb, known.evBb!, 1e-5);
    near(row.conditionalProbability, known.conditionalProbability!, 1e-12);
    near(row.ownReachWeight * row.opponentMass, row.compatibleMass);
    const native = JSON.parse(
      execFileSync(
        config.python,
        [
          "-I",
          "-S",
          "-B",
          config.viewer,
          full.archive,
          full.manifestSha256,
          "hand",
          "--path",
          JSON.stringify(left.study.path),
          "--combo",
          reverse,
        ],
        { encoding: "utf8" },
      ),
    );
    assert.deepEqual(row.actionEvBb, native.actionEv);
    assert.deepEqual(row.allocation, native.strategy);
    assert.equal(row.eqr, native.eqr);
    const eq = await (await get(target, "/equity")).json();
    assert.equal(
      eq.results.find((r: { combo: string }) => r.combo === known.combo).equity,
      native.eq,
    );
    const facing = await views.view(key, "1", 1);
    assert.deepEqual(facing.stacksBb, [83.4, 90]);
    assert.ok(facing.rows.some((r) => r.actionEvBb?.[0] === 0));
    const terminal = await views.view(key, "1.0", 1);
    assert.equal(terminal.kind, "terminal");
    assert.equal(terminal.study.evBb[1], 0);
    assert.equal(terminal.study.equity[1], null);
  } finally {
    await app.close();
  }
  const reopened = startRuntime({ port: 0, directory, studyConfig: file });
  try {
    const view = await reopened.service.real.offlineStudies.view(
      key,
      "0.0.0",
      1,
    );
    assert.deepEqual(view.study.path, [0, 0, "2d"]);
    assert.equal(view.publicBoard.length, 4);
  } finally {
    await reopened.close();
  }
});
