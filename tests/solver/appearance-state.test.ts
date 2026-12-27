import assert from "node:assert/strict";
import { test } from "node:test";
import {
  browserAppearance,
  cleanAppearanceUrl,
  themes,
} from "../../src/app/appearance-state.ts";

const old = "riverline.product.appearance.v1";
const night = "riverline.coral.night";
const tone = "riverline.hu.theme.v1";
const skin = "riverline.hu.skin.v1";
const key = "asksolver.ui.appearance.v2";
function fake(values: Record<string, string>) {
  const data = new Map(Object.entries(values));
  return {
    data,
    getItem: (name: string) => data.get(name) ?? null,
    setItem: (name: string, value: string) => data.set(name, value),
    removeItem: (name: string) => data.delete(name),
  };
}

test("only the three identifiers are accepted, without initializing unused storage", () => {
  assert.deepEqual(themes, ["coral", "porcelain", "obsidian"]);
  const empty = fake({});
  assert.deepEqual(
    browserAppearance(() => empty),
    { theme: "coral", status: "ready" },
  );
  assert.equal(empty.data.size, 0);
  for (const theme of themes) {
    const storage = fake({ [key]: theme, [old]: "original", [night]: "true" });
    assert.equal(browserAppearance(() => storage).theme, theme);
  }
  assert.equal(browserAppearance(() => fake({ [key]: "felt" })).theme, "coral");
});

test("migration uses the visible old choice, keeps unrelated data and cannot re-run", () => {
  for (const [brand, dark, hu, expected] of [
    ["coral", "false", "matte", "coral"],
    ["coral", "true", "day", "obsidian"],
    ["original", "true", "day", "porcelain"],
    ["original", "false", "matte", "obsidian"],
    ["graphite", "false", "day", "obsidian"],
    ["original-night", "false", "day", "obsidian"],
    ["unrecognized", "false", "day", "coral"],
  ]) {
    const keep = {
      "asksolver.ui.locale.v1": "en",
      draft: "keep",
      recent: "unchanged",
    };
    const storage = fake({
      ...keep,
      [old]: brand,
      [night]: dark,
      [tone]: hu,
      [skin]: "silver",
    });
    const read = () => browserAppearance(() => storage);
    assert.equal(read().theme, expected);
    assert.equal(read().theme, expected);
    assert.deepEqual(Object.fromEntries(storage.data), {
      ...keep,
      [key]: expected,
    });
  }
});

test("restricted browser storage does not discard a recoverable preference", () => {
  const denied = () => {
    throw Error("read only");
  };
  assert.deepEqual(browserAppearance(denied), {
    theme: "coral",
    status: "temporary",
  });
  const storage = fake({ [old]: "coral", [night]: "true", [skin]: "glass" });
  assert.deepEqual(
    browserAppearance(() => ({ ...storage, setItem: denied })),
    {
      theme: "obsidian",
      status: "temporary",
    },
  );
  assert.equal(storage.data.size, 3);
});

test("obsolete visual hints cannot select a layout or disturb an encoded study route", () => {
  const url = new URL(
    "http://localhost/solver/real?study=a%20b&huSkin=felt&path=1.2&huVisual=day&huSkin=glass&other=x%2Fy#card",
  );
  assert.equal(
    cleanAppearanceUrl(url),
    "/solver/real?study=a%20b&path=1.2&other=x%2Fy#card",
  );
  assert.equal(
    cleanAppearanceUrl(new URL("http://localhost/play?huVisual=matte")),
    "/play",
  );
  assert.equal(
    cleanAppearanceUrl(new URL("http://localhost/play?x=huVisual")),
    undefined,
  );
});
