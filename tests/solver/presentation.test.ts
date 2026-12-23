import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { presentation } from "../../runtime/research/presentation.ts";

const target = {
  study: "study-" + "a".repeat(64),
  initialPath: "0.1",
  panel: "strategy",
  seat: 0,
  combo: "7d7h",
} as const;
test("only the connected desktop can confirm its current selection", async () => {
  let t = 0;
  const p = presentation(() => t);
  const viewer = randomUUID();
  const poll = { viewer, action: "poll" };
  assert.throws(() => p.current(), { code: "VIEW_UNAVAILABLE" });
  assert.equal(p.desktop(poll, false).active, false);
  assert.equal(p.desktop(poll, true).active, true);
  const shown = p.show(p.current(), target);
  const command = p.desktop(poll, true).command!;
  assert.equal(command.combo, target.combo);
  assert.equal(
    p.desktop({ ...poll, viewer: randomUUID() }, true).active,
    false,
  );
  assert.deepEqual(
    p.desktop({ ...poll, ack: { id: randomUUID(), status: "shown" } }, true)
      .command,
    command,
  );
  await assert.rejects(p.show(viewer, target), { code: "BUSY" });
  assert.equal(
    p.desktop({ ...poll, ack: { id: command.id, status: "shown" } }, true)
      .command,
    null,
  );
  assert.equal((await shown).status, "shown");
  t += 5000;
  assert.equal(p.live(), false);
  await assert.rejects(p.show(viewer, target), { code: "VIEW_UNAVAILABLE" });
});
test("failed displays, revocation, leave and timeouts never claim success or replay late", async () => {
  const viewer = randomUUID();
  const poll = { action: "poll", viewer };
  for (const cause of ["failed", "off", "leave", "timeout"]) {
    const p = presentation(Date.now, 40);
    p.desktop(poll, true);
    const done = p.show(viewer, target);
    const id = p.desktop(poll, true).command!.id;
    if (cause === "failed")
      p.desktop({ ...poll, ack: { id, status: "failed" } }, true);
    if (cause === "leave") p.desktop({ action: "leave", viewer }, true);
    if (cause === "off") p.reset();
    await assert.rejects(done, { code: "VIEW_UNAVAILABLE" });
    assert.equal(p.desktop(poll, true).command, null);
  }
});
