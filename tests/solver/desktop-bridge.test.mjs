import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

test("the installed bridge scopes the window credential to same-origin API and exact update POST", async () => {
  const origin = "http://127.0.0.1:45980";
  const window = {
    fetch: async (request, options) => [
      request.headers.get("X-Host-Session"),
      options?.redirect,
    ],
  };
  const file = new URL("../../desktop/go/host/host.js", import.meta.url);
  runInNewContext(readFileSync(file, "utf8"), {
    window,
    location: new URL(origin + "/play"),
    sessionStorage: { getItem: () => "test-session" },
    Request,
    URL,
    MutationObserver: class {},
    addEventListener() {},
  });
  for (const [path, method, allowed] of [
    [origin + "/_host/updates", "POST", true],
    [origin + "/_host/updates?", "POST", false],
    [origin + "/_host/updates?x=1", "POST", false],
    [origin + "/_host/updates", "GET", false],
    [origin + "/_host/updates/", "POST", false],
    [origin + "/_host/%75pdates", "POST", false],
    [origin + "/_host/updates#fragment", "POST", false],
    ["http://127.0.0.1:45981/_host/updates", "POST", false],
    ["https://example.invalid/api/research", "POST", false],
    [origin + "/api/analysis/session", "GET", true],
  ]) {
    const got = await window.fetch(path, { method });
    assert.deepEqual(got, allowed ? ["test-session", "error"] : [null, undefined], path);
  }
});
