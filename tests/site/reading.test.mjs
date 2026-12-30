import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { base, release, withdrawn } from "../../scripts/site/content.mjs";
import { slugs } from "../../scripts/site/guides.mjs";
import { readingSlugs } from "../../scripts/site/reading.mjs";

const raw = (file) => readFileSync("site/" + file, "utf8");
const page = (path) => raw(path + "index.html");
const body = (html) =>
  html
    .split(/<body\b[^>]*>/)[1]
    .replaceAll(
      /<(?:style|script|noscript)\b[^>]*>[\s\S]*?<\/(?:style|script|noscript)>/g,
      "",
    );
const linked = (html) =>
  Array.from(body(html).matchAll(/<a\b[^>]*\bhref="([^"]+)"/g), (m) =>
    m[1].replaceAll("&amp;", "&"),
  );
const json = (html) =>
  Array.from(
    html.matchAll(/<script type="application\/ld\+json">(.+?)<\/script>/g),
    (m) => JSON.parse(m[1]),
  );
const index = raw("llms.txt");

test("Both languages have direct routes, reciprocal alternates and discoverable article references", () => {
  const sitemap = raw("sitemap.xml");
  const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.equal(locs.length, new Set(locs).size);
  assert.equal(locs.length, 2 * (1 + slugs.length));
  assert.equal(new Set(readingSlugs).size, readingSlugs.length);
  for (const [lang, other] of [
    ["", "en/"],
    ["en/", ""],
  ]) {
    const home = page(lang);
    assert(linked(home).includes("learn/"));
    assert(linked(home).includes("about/"));
    const library = linked(page(lang + "learn/"));
    for (const slug of readingSlugs) {
      const html = page(lang + slug),
        url = base + lang + slug;
      assert(locs.includes(url), url);
      assert(index.includes("(" + url + ")"), url);
      assert(!html.includes("noindex"));
      assert(html.includes('rel="canonical" href="' + url + '"'));
      assert(
        html.includes(
          'hreflang="' +
            (other ? "en" : "zh-Hans") +
            '" href="' +
            base +
            other +
            slug +
            '"',
        ),
      );
      assert(
        linked(html).some((h) => new URL(h, url).href === base + other + slug),
      );
      const [crumb, meta] = json(html);
      assert.equal(crumb.itemListElement.at(-1).item, url);
      assert.equal(meta.url, url);
      assert.equal(meta.inLanguage, lang ? "en" : "zh-Hans");
      if (!["learn/", "about/"].includes(slug)) {
        assert(library.includes("../" + slug), slug);
        assert.equal(meta["@type"], "Article");
        assert(body(html).includes("<h1>" + meta.headline + "</h1>"));
        assert(meta.citation.length >= 2);
        const hrefs = linked(html).map((h) => new URL(h, url).href);
        for (const link of meta.citation) assert(hrefs.includes(link), link);
        for (const link of hrefs) {
          const target = new URL(link);
          if (target.href.startsWith(base) && target.hash) {
            const doc = page(
              target.pathname.slice(new URL(base).pathname.length),
            );
            assert(doc.includes('id="' + target.hash.slice(1) + '"'), link);
          }
        }
      }
    }
  }
});

test("Precomputed turn readings survive without JS and do not follow installer updates", () => {
  const sample = JSON.parse(raw("samples/index.json"));
  const data = JSON.parse(raw("samples/astra-turn-ac-1-1.json"));
  const row = (key) =>
    data["1-1-ac-0-2"].original.rows[0].find((x) => x[0] === key);
  assert(!/AA and QQ versus KK|River tutorial/.test(index));
  assert(index.includes("v" + sample.version + " example"));
  for (const lang of ["", "en/"]) {
    const about = body(page(lang + "about/"));
    assert(about.includes("v" + sample.version));
    if (!withdrawn) assert(about.includes(release.tag));
    if (withdrawn) continue;
    for (const path of ["sandbox/", "equity-vs-ev/"]) {
      const text = body(page(lang + path));
      for (const key of ["7s7h", "9s9d"]) {
        assert(text.includes((100 * row(key)[3]).toFixed(2) + "%"));
        assert(
          text.includes(row(key)[6][1].toFixed(3).replace("-", "−") + " bb"),
        );
      }
      assert(text.includes("v" + sample.version));
    }
    assert(body(page(lang + "sandbox/")).includes('href="../equity-vs-ev/"'));
    assert(body(page(lang + "equity-vs-ev/")).includes("node=1-1-ac-0-2"));
  }
});

test("Capacity examples distinguish resident buffers from the runtime allowance and cap", () => {
  for (const lang of ["", "en/"]) {
    const html = body(page(lang + "gpu-memory/"));
    for (const bytes of [9081755236, 6930578208, 4645962116]) {
      assert(html.includes(bytes.toLocaleString("en-US")));
      assert(html.includes((bytes / 2 ** 30).toFixed(3)));
      assert(html.includes(((bytes + (384 << 20)) / 2 ** 30).toFixed(3)));
    }
    for (const [i, expected] of [0, 1, 2].entries()) {
      const row = html
        .split('class="result-' + i + '"')[1]
        .split(/class="result-|<small>/)[0];
      assert.equal(
        (row.match(/class="read-meter fits"/g) || []).length,
        expected,
      );
    }
  }
});
