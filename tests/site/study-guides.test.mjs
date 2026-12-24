import test from "node:test";
import assert from "node:assert/strict";
import { guide } from "../../scripts/site/guides.mjs";
import { studyGuide, studySlugs } from "../../scripts/site/study-guides.mjs";

// These values identify the independently documented cases, not a snapshot of renderer prose.
const cases = {
  "study-first-query/": {
    source: /AskSolver\/blob\/[0-9a-f]{40}\/site\/media\/workbench-evidence\.json$/,
    related: "quick-start/",
    sections: [
      [/研究的根节点|河牌/, /study root|starts on the river/],
      [/59\.85%.*40\.15%.*98\.11%.*1\.89%/, /59\.85%.*40\.15%.*98\.11%.*1\.89%/],
      [/11\.0383 bb.*8\.5041 bb.*2\.5341 bb.*58\.65%/, /11\.0383 bb.*8\.5041 bb.*2\.5341 bb.*58\.65%/],
      [/教育存档|已有.*存档/, /educational archive/],
    ],
    forbidden: /92\.170%/,
  },
  "study-bb77/": {
    source: /AskSolver\/blob\/[0-9a-f]{40}\/docs\/examples\/bb-77\.md$/,
    related: "study-first-query/",
    sections: [
      [/57\.979%.*40\.143%/, /57\.979%.*40\.143%/],
      [/92\.170%.*6\.564%.*1\.266%/, /92\.170%.*6\.564%.*1\.266%/],
      [/3\.965552 bb.*3\.961818 bb.*0\.003734 bb/, /3\.965552 bb.*3\.961818 bb.*0\.003734 bb/],
      [/0\.0872%.*重算/, /0\.0872%.*new tree and solve/],
    ],
    forbidden: /98\.11%/,
  },
  "study-river-lock/": {
    source: /AskSolver\/blob\/[0-9a-f]{40}\/docs\/examples\/river-lock\.md$/,
    related: "study-bb77/",
    sections: [
      [/15 bb.*IP.*35 bb/, /15 bb.*IP.*35 bb/],
      [/45\.433%.*55\.433%/, /45\.433%.*55\.433%/],
      [/45\.433%.*53\.529%.*8\.096/, /45\.433%.*53\.529%.*8\.096/],
      [/0\.4559 bb.*特定约束/, /0\.4559 bb.*specific constraint/],
    ],
  },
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
  const slug = "study-first-query/";
  const html = guide(slug, true);
  for (const [mutation, reason] of [
    [html.replace(/<p>The range checks[\s\S]*?<\/p>/, "<p>Repeated words are not the verified case facts.</p>"), /compare evidence/],
    [html.replace(/(rel="canonical" href=")[^"]+/, "$1" + base + "study-first-query/"), /canonical route/],
    [html.replace("id=\"compare\"", "id=\"spot\""), /unique ordered anchors/],
    [html.replace("Separate the range from a hand", "Match the position"), /distinct visible headings/],
    [html.replace("site/media/workbench-evidence.json", "docs/examples/bb-77.md"), /case evidence link/],
    [html.replace('<html lang="en">', '<html lang="zh-Hans">'), /locale/],
  ]) {
    assert.notEqual(mutation, html);
    assert.throws(() => verifyGuide(mutation, slug, true), reason);
  }
});
