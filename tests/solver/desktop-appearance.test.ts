import { test } from "node:test";
import assert from "node:assert/strict";
import { setImmediate as tick } from "node:timers/promises";
import {
  isDesktopAppearance,
  readDesktopTheme,
  saveDesktopTheme,
  type DesktopTheme,
} from "../../src/app/desktop-appearance.ts";

test("desktop themes are session-only API calls. A late initial read cannot overwrite queued changes", async (t) => {
  const sent: unknown[] = [];
  const respond: ((v: Response) => void)[] = [];
  const original = Object.getOwnPropertyDescriptor(globalThis, "document");
  const fake = (desktop: boolean) =>
    Object.defineProperty(globalThis, "document", {
      value: {
        querySelector: (s: string) =>
          desktop && s === 'script[src="/host.js"]' ? {} : null,
      },
      configurable: true,
    });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "document", original);
    else Reflect.deleteProperty(globalThis, "document");
  });
  t.mock.method(globalThis, "fetch", (path: unknown, init: RequestInit) => {
    assert.equal(path, "/_host/desktop");
    assert.equal(init.method, "POST");
    assert.equal(init.redirect, "error");
    assert.equal(init.cache, "no-store");
    assert.equal(
      new Headers(init.headers).get("Content-Type"),
      "application/json",
    );
    sent.push(JSON.parse(String(init.body)));
    return new Promise<Response>((resolve) => respond.push(resolve));
  });
  fake(false);
  assert.equal(isDesktopAppearance(), false);
  await assert.rejects(readDesktopTheme());
  fake(true);
  assert.equal(isDesktopAppearance(), true);
  await assert.rejects(saveDesktopTheme("graphite" as DesktopTheme));
  assert.deepEqual(sent, []);
  const initial = readDesktopTheme();
  await tick();
  const first = saveDesktopTheme("porcelain");
  const second = saveDesktopTheme("obsidian");
  const last = saveDesktopTheme("coral");
  await tick();
  assert.deepEqual(sent, [
    { op: "theme" },
    { op: "set-theme", id: "porcelain" },
  ]);
  respond[0](Response.json({ mode: "ready", theme: "obsidian" }));
  await assert.rejects(initial, { name: "AbortError" });
  respond[1](Response.json({ mode: "ready", theme: "porcelain" }));
  assert.equal((await first).theme, "porcelain");
  await tick();
  respond[2](new Response(null, { status: 409 }));
  await assert.rejects(second);
  await tick();
  respond[3](Response.json({ mode: "ready", theme: "coral" }));
  assert.equal((await last).theme, "coral");
  assert.deepEqual(sent.slice(2), [
    { op: "set-theme", id: "obsidian" },
    { op: "set-theme", id: "coral" },
  ]);
  const ctrl = new AbortController();
  ctrl.abort();
  await assert.rejects(saveDesktopTheme("obsidian", ctrl.signal), {
    name: "AbortError",
  });
  assert.equal(sent.length, 4);
  const backup = readDesktopTheme();
  await tick();
  respond[4](Response.json({ mode: "backup", theme: "obsidian" }));
  assert.deepEqual(await backup, { mode: "backup", theme: "obsidian" });
  const bad = readDesktopTheme();
  await tick();
  respond[5](Response.json({ mode: "ready", theme: "unknown", recent: [{}] }));
  await assert.rejects(bad);
  const wrong = saveDesktopTheme("porcelain");
  await tick();
  respond[6](Response.json({ mode: "ready", theme: "coral" }));
  await assert.rejects(wrong);
});
