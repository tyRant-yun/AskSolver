import assert from "node:assert/strict";
import { test } from "node:test";
import { Duplex } from "node:stream";
import { setImmediate as tick } from "node:timers/promises";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { DesktopPlatform } from "../../runtime/desktop-platform.ts";
import { desktopRecents } from "../../runtime/desktop-recents.ts";
import { managedStudies } from "../../runtime/analysis/managed-studies.ts";
import {
  recentCommand,
  recentResponse,
} from "../../contracts/desktop-workspace.ts";

const a = "a".repeat(64),
  b = "b".repeat(64);
function fixture() {
  const sent: Array<{ op: string; id: string; digest?: string }> = [];
  const wire = new Duplex({
    read() {},
    write(buf, _, next) {
      sent.push(JSON.parse(buf));
      next();
    },
  });
  const platform = new DesktopPlatform();
  assert(platform.attach(wire));
  const recent = (mode: string, digests: string[], id = sent.at(-1)!.id) => {
    const raw =
      JSON.stringify({
        id,
        action: "recent",
        mode,
        entries: digests.map((digest, i) => ({ digest, at: i + 1 })),
      }) + "\n";
    wire.push(raw.slice(0, 675));
    if (raw.length > 675) wire.push(raw.slice(675));
  };
  return { wire, sent, platform, recent };
}

test("recent titles follow current publication, file and trash state, never paths", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "recent-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const book = managedStudies(dir),
    file = join(book.library, "candidate.pending");
  const receipt = {
    mode: "full",
    manifestSha256: a,
    gameId: b,
    archiveBytes: 4,
    board: ["2c", "3d", "4h"],
    nodes: 1,
  };
  writeFileSync(file, "good");
  book.publish(file, receipt, "局面", a);
  const title = () => [...book.recentTitles([a, b]).values()];
  assert.deepEqual(title(), ["局面"]);
  book.manage({ action: "rename", key: a, name: "河牌 β" });
  assert.deepEqual(title(), ["河牌 β"]);
  book.manage({ action: "trash", key: a });
  assert.deepEqual(title(), []);
  book.manage({ action: "restore", key: a });
  assert.deepEqual(title(), ["河牌 β"]);
  const archive = join(book.library, a + ".rls");
  writeFileSync(archive, "bad size");
  assert.deepEqual(title(), []);
  writeFileSync(archive, "good");
  writeFileSync(
    join(book.home, "gpu-publish.json"),
    JSON.stringify({ id: randomUUID(), receipt, title: "pending" }),
  );
  assert.deepEqual(title(), []);
});

test("only current approved views add shortcuts, forget invalidates pending replies, practice blocks late results", async (t) => {
  const { sent, platform, recent } = fixture();
  t.after(() => platform.close());
  let allowed = true;
  const catalog = {
    recentTitles: (keys: readonly string[]) =>
      new Map(keys.filter((d) => d === a || d === b).map((k) => [k, "test"])),
  };
  const history = desktopRecents(platform, catalog, () => allowed);
  const open = (digest: string, params = "") =>
    history.begin("study-" + digest, new URLSearchParams(params));
  const old = open(a),
    current = open(b);
  current?.(b);
  old?.(a);
  for (const params of [
    "report=chance",
    "values=1",
    "equity=1",
    "combo=2c3d",
    "player=1",
  ])
    open(a, params)?.(a);
  open(a)?.(b);
  assert.deepEqual(
    sent.map((r) => [r.op, r.digest]),
    [["visit", b]],
  );
  const inaccessible = open(a);
  allowed = false;
  inaccessible?.(a);
  assert.equal(sent.length, 1);
  allowed = true;
  const removed = open(a);
  const forget = history.request({ op: "forget", digest: a });
  assert.equal(sent.at(-1)?.op, "forget");
  recent("ready", [b]);
  assert.deepEqual(await forget, {
    mode: "ready",
    entries: [{ digest: b, title: "test", at: 1 }],
  });
  removed?.(a);
  assert.equal(sent.at(-1)?.op, "forget");
  const list = history.request({ op: "list" });
  allowed = false;
  recent("ready", [b]);
  assert.equal(await list, undefined);
  assert.equal(await history.request({ op: "forget", digest: a }), undefined);
  assert.equal(sent.length, 3);
  assert(!recentCommand.safeParse({ op: "visit", digest: a }).success);
  assert(!recentCommand.safeParse({ op: "list", path: "private" }).success);
  assert(
    !recentResponse.safeParse({
      mode: "ready",
      entries: [{ digest: a, title: "ok", at: 1, path: "private" }],
    }).success,
  );
});

test("fragmented recent frames are correlated, cancellation and pipe loss cannot revive stale rows", async (t) => {
  const { platform, wire, sent, recent } = fixture();
  t.after(() => platform.close());
  const list = platform.recent({ op: "list" });
  const keys = Array.from({ length: 12 }, (_, i) => i.toString(16).repeat(64));
  recent("backup", keys);
  assert.deepEqual(
    (await list).entries.map((x) => x.digest),
    keys,
  );
  const ctrl = new AbortController();
  const next = platform.recent({ op: "list" }, ctrl.signal);
  const stale = sent.at(-1)!.id;
  ctrl.abort();
  await assert.rejects(next, { name: "AbortError" });
  const active = platform.recent({ op: "list" });
  recent("ready", [a], stale);
  recent("ready", [b]);
  assert.equal((await active).entries[0]?.digest, b);
  const pending = platform.recent({ op: "list" });
  wire.push(
    JSON.stringify({
      id: sent.at(-1)!.id,
      action: "recent",
      mode: "ready",
      entries: [{ digest: a, at: 1, title: "not allowed" }],
    }) + "\n",
  );
  await assert.rejects(pending, { code: "PLATFORM_UNAVAILABLE" });
  await tick();
  assert(wire.destroyed);
});
