import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { test } from "node:test";
import { startRuntime } from "../../runtime/server.ts";

function latch<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

test(
  "only an authorized constraint preview follows the HTTP client lifetime",
  { timeout: 12000 },
  async (t) => {
    const directory = mkdtempSync(join(tmpdir(), "preview-"));
    const app = startRuntime({
      directory,
      port: 0,
      workspaceId: "preview-abort",
    });
    const release = latch<void>();
    t.after(async () => {
      release.resolve();
      await app.close();
      rmSync(directory, { recursive: true, force: true });
    });
    if (!app.server.listening) await once(app.server, "listening");
    const addr = app.server.address();
    assert(addr && typeof addr === "object" && app.research);
    const origin = "http://127.0.0.1:" + addr.port;
    const { token } = await (
      await fetch(origin + "/api/analysis/session")
    ).json();
    const seen = latch<AbortSignal | undefined>();
    let count = 0;
    app.research.call = async (
      tool,
      _input,
      compute,
      local,
      signal?: AbortSignal,
    ) => {
      assert(compute);
      assert.equal(local, undefined);
      count++;
      if (tool === "constraint.preview") {
        seen.resolve(signal);
        await release.promise;
      } else assert.equal(signal, undefined);
      return { ok: true, data: null };
    };
    const call = (tool: string, key: string, signal?: AbortSignal) =>
      fetch(origin + "/api/research", {
        method: "POST",
        signal,
        headers: {
          origin,
          "x-riverline-session": key,
          "content-type": "application/json",
        },
        body: JSON.stringify({ tool, input: {} }),
      });
    assert.equal((await call("constraint.preview", "invalid")).status, 403);
    assert.equal(count, 0);
    assert.deepEqual(await (await call("constraint.submit", token)).json(), {
      ok: true,
      data: null,
    });
    const cancel = new AbortController();
    const response = call("constraint.preview", token, cancel.signal).catch(
      (e) => e,
    );
    const signal = await seen.promise;
    assert(signal && !signal.aborted);
    const stopped = once(signal, "abort");
    cancel.abort();
    await stopped;
    assert.equal((await response).name, "AbortError");
    assert.equal(count, 2);
  },
);
