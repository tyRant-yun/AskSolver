import test from "node:test";
import assert from "node:assert/strict";
import { guide } from "../../scripts/site/guides.mjs";
import { studyGuide, studySlugs } from "../../scripts/site/study-guides.mjs";

// These values identify the independently documented cases, not a snapshot of renderer prose.
const cases = {
  "study-gpu-benchmark/": {
    source: /AskSolver-Core\/blob\/[0-9a-f]{40}\/benchmarks\/tts\/w4\/paper\.zh-CN\.md$/,
    related: "performance/",
    sections: [
      [/0\.1%.*CPU FP64.*新进程.*100/, /0\.1%.*CPU FP64.*fresh process.*100/],
      [/121\.36.*106\.09.*75\.74.*66\.39/, /121\.36.*106\.09.*75\.74.*66\.39/],
      [/4,369 MiB.*拒绝/, /4,369 MiB.*rejection/],
      [/公开 JSON.*离线校验器/, /public JSON.*offline verifier/],
    ],
  },
};

const base = "https://tyrant-yun.github.io/AskSolver/";
function verifyGuide(html, slug, en) {
  const expected = cases[slug];
  assert.ok(expected, "known guide case");
  const actual = base + (en ? "en/" : "") + slug;
  assert.ok(html.includes(`<html lang="${en ? "en" : "zh-Hans"}">`), "locale");
  assert.ok(html.includes(`<link rel="canonical" href="${actual}">`), "canonical route");
  for (const [locale, route] of [["en", "en/"], ["zh-Hans", ""], ["x-default", ""]]) {
    assert.ok(html.includes(`<link rel="alternate" hreflang="${locale}" href="${base}${route}${slug}">`), "language alternate route");
  }
  const aside = html.match(/<aside>([\s\S]*?)<\/aside>/)?.[1];
  assert.ok(aside, "visible evidence aside");
  const urls = [...aside.matchAll(/<a\b[^>]*\bhref="([^"]+)"[^>]*>[^<]+<\/a>/g)].map(m => m[1]);
  assert.ok(urls.some(href => href.startsWith("https://github.com/tyRant-yun/") && expected.source.test(href)), "case evidence link");
  assert.ok(urls.includes("../" + expected.related), "related guide link");

  // Scope each assertion to its actual rendered list item, not metadata or a hidden string.
  const body = html.match(/<ol>([\s\S]*?)<\/ol>/)?.[1];
  assert.ok(body, "visible instructions");
  const items = [...body.matchAll(/<li><h2><span id="([^"]+)">([^<]+)<\/span><\/h2><p>([\s\S]*?)<\/p><\/li>/g)];
  assert.deepEqual(items.map(m => m[1]), ["spot", "compare", "interpret", "verify"], "unique ordered anchors");
  assert.equal(new Set(items.map(m => m[2])).size, items.length, "distinct visible headings");
  for (const [i, item] of items.entries()) {
    assert.equal([...html.matchAll(new RegExp('id="' + item[1] + '"', "g"))].length, 1, "unique DOM anchor");
    assert.match(item[3], expected.sections[i][en ? 1 : 0], `${slug} ${item[1]} evidence`);
  }
  if (expected.forbidden) assert.doesNotMatch(body, expected.forbidden, "unrelated receipt");
}

test("published bilingual study guides render the documented routes, case facts and evidence links", () => {
  assert.deepEqual([...studySlugs].sort(), Object.keys(cases).sort());
  const titles = new Set(), descriptions = new Set();
  for (const slug of studySlugs) for (const en of [false, true]) {
    const html = guide(slug, en);
    verifyGuide(html, slug, en);
    const title = html.match(/<title>([^<]+)<\/title>/)?.[1];
    const description = html.match(/<meta name="description" content="([^"]+)">/)?.[1];
    assert.ok(title && description);
    titles.add(title);
    descriptions.add(description);
  }
  assert.equal(titles.size, Object.keys(cases).length * 2);
  assert.equal(descriptions.size, titles.size);
  assert.equal(studyGuide("unknown/", a => a, () => ""), null);
});

test("guide oracle rejects deleted evidence, an incorrect published route, duplicate headings and anchors", () => {
  const slug = "study-gpu-benchmark/";
  const html = guide(slug, true);
  for (const [mutation, reason] of [
    [html.replace(/<p>[^<]*121\.36[^<]*<\/p>/, "<p>Repeated words are not the verified case facts.</p>"), /compare evidence/],
    [html.replace(/(rel="canonical" href=")[^"]+/, "$1" + base + "study-gpu-benchmark/"), /canonical route/],
    [html.replace("id=\"compare\"", "id=\"spot\""), /unique ordered anchors/],
    [html.replace("Read both boards, not the fastest run", "Define done before comparing times"), /distinct visible headings/],
    [html.replace("paper.zh-CN.md", "docs/examples/bb-77.md"), /case evidence link/],
    [html.replace('<html lang="en">', '<html lang="zh-Hans">'), /locale/],
  ]) {
    assert.notEqual(mutation, html);
    assert.throws(() => verifyGuide(mutation, slug, true), reason);
  }
});
