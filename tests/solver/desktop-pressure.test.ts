import assert from "node:assert/strict";
import { Duplex } from "node:stream";
import { test } from "node:test";
import { setImmediate as tick } from "node:timers/promises";
import { z } from "zod";

import { DesktopPlatform } from "../../runtime/desktop-platform.ts";
import { DesktopReaders } from "../../runtime/go-policy-readers.ts";
import type { StudyReader } from "../../runtime/engines/offline-study-reader.ts";
import { HybridReader } from "../../runtime/engines/policy-hybrid-reader.ts";

const digest = "f".repeat(64);

test("pressure can arrive after the caller leaves and never implies cancellation", async (t) => {
  const pool = new DesktopReaders("isolated");
  let released = 0;
  const remove = pool.onPressure(() => released++);
  const wire = new Duplex({
    read() {},
    write(_bytes, _encoding, done) {
      done();
    },
  });
  const platform = new DesktopPlatform(() => pool.discardPrepared());
  assert(platform.attach(wire));
  t.after(() => {
    platform.close();
    pool.close();
  });
  wire.push('{"action":"trim","id":""}\n');
  await tick();
  assert.equal(released, 1);
  remove();
  wire.push('{"action":"trim","id":""}\n');
  await tick();
  assert.equal(released, 1);
  assert(!wire.destroyed);
});

for (const progressing of [true, false]) {
  test(
    progressing
      ? "bank commits extend idle budget beyond original deadline"
      : "repeated heartbeats and retries cannot hide a stalled bank",
    async (t) => {
      let now = 0,
        polls = 0,
        releases = 0;
      t.mock.method(performance, "now", () => now);
      const stream = {
        available() {
          return true;
        },
        async request<T>(
          schema: z.ZodType<T>,
          cmd: Parameters<StudyReader["request"]>[1],
        ) {
          switch (cmd.op) {
            case "subscribe":
              return schema.parse({ subscription: "1".repeat(32) });
            case "release":
              releases++;
              return schema.parse({ ok: true });
            case "state": {
              polls++;
              now += 75;
              // No approximate values. Eviction is a distinct terminal response.
              return schema.parse({
                jobId: cmd.subscription,
                status: polls === 6 ? "evicted" : "running",
                error: null,
                archiveSha256: digest,
                physicalPath: [],
                seat: 0,
                requested: "values",
                readiness: {
                  equity: "deferred",
                  ev: "deferred",
                  "action-ev": "deferred",
                },
                evaluatorSha256: "2".repeat(64),
                bankProgress: { completed: progressing ? polls : 0, total: 49 },
                attempts: polls,
                preemptions: polls - 1,
                shared: false,
              });
            }
            default:
              throw Error("unexpected command");
          }
        },
      };
      const hybrid = new HybridReader(stream, digest, 100);
      await assert.rejects(hybrid.read(z.never(), [], 0, "values"), {
        code: progressing ? "POLICY_VALUE_EVICTED" : "POLICY_VALUE_TIMEOUT",
      });
      assert.equal(releases, 1);
      if (progressing) assert.equal(polls, 6);
      else assert(polls < 6);
    },
  );
}
