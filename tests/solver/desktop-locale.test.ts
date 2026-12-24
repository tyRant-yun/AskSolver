import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { desktopLocale } from "../../runtime/desktop-locale.ts";
import { languageDefault } from "../../contracts/product-locale.ts";

test("first launch uses OS display language, never turns missing preferences into explicit Chinese", () => {
  for (const os of ["zh-CN", "zh-Hant-TW", "ZH-hk", "zh"])
    assert.equal(languageDefault(os), "zh-CN");
  for (const os of ["en-GB", "de-DE", "ja-JP", "", undefined])
    assert.equal(languageDefault(os), "en");
});
test("stable preferences override stale origin migrations after restarts and culture changes", () => {
  const root = mkdtempSync(join(tmpdir(), "asksolver-locale-"));
  try {
    const a = desktopLocale(root, "de-DE");
    const html = a.embed('<html lang="zh-CN">');
    assert.match(html, /data-locale-system="en" data-locale-choice=""/);
    const cap = html.match(/data-locale-cap="([^"]+)"/)![1];
    const headers = {
      host: "127.0.0.1:41001",
      origin: "http://127.0.0.1:41001",
      "x-asksolver-locale-cap": cap,
      "x-asksolver-ui-locale": "zh-CN",
      "x-asksolver-locale-mode": "migrate",
    };
    assert.equal(
      a.update("POST", { ...headers, origin: "http://localhost:5173" }).status,
      403,
    );
    assert.equal(
      a.update("POST", { ...headers, "x-asksolver-locale-cap": "bad" }).status,
      403,
    );
    assert.equal(
      a.update("POST", { ...headers, "x-asksolver-ui-locale": "de" }).status,
      400,
    );
    assert.equal(a.update("GET", headers).status, 405);
    assert.deepEqual(a.update("POST", headers), {
      status: 200,
      locale: "zh-CN",
    });
    assert.deepEqual(
      a.update("POST", {
        ...headers,
        "x-asksolver-ui-locale": "en",
        "x-asksolver-locale-mode": "select",
      }),
      { status: 200, locale: "en" },
    );
    assert.deepEqual(a.update("POST", headers), { status: 200, locale: "en" });
    const b = desktopLocale(root, "zh");
    assert.match(
      b.embed("<html>"),
      /data-locale-system="zh-CN" data-locale-choice="en"/,
    );
    assert.equal(b.update("POST", headers).status, 403);
    writeFileSync(join(root, "ui-locale.v1.json"), "{broken");
    assert.match(
      desktopLocale(root, "en").embed("<html>"),
      /data-locale-choice=""/,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
