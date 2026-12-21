// Run from the repository root. Local checks do not imply that Pages or the ZIP are live.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, lstatSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import {
  release,
  showcase,
  base,
  repo,
  features,
  extras,
} from "./site/content.mjs";

execFileSync(process.execPath, ["scripts/site/build.mjs", "--check"], {
  stdio: "inherit",
});
assert.equal(base, "https://tyrant-yun.github.io/riverline/");
assert.equal(repo, "https://github.com/tyRant-yun/riverline");
const dir = repo + "/releases/download/" + release.tag + "/";
const zip = dir + release.file;
const notes = repo + "/releases/tag/" + release.tag;
const read = (path) => readFileSync(join("site", path), "utf8");
const readInputs = JSON.parse(read("media/case.json"));
assert(readInputs.build.productCommit.startsWith(showcase.source));
assert.equal(readInputs.build.dirty, false);
assert.deepEqual(readInputs.board, showcase.board);
assert.equal(readInputs.potBB, showcase.pot);
assert.equal(readInputs.effectiveStackBB, showcase.stack);
assert.equal(
  readInputs.streetMenus.river[0].bet,
  showcase.actions.map((a) => a.percent + "%").join(","),
);
for (const [i, seat] of readInputs.rangeOrder.entries()) {
  const rows = read("media/" + seat + ".txt")
    .trim()
    .split(",");
  assert.deepEqual(
    Object.fromEntries(
      rows.map((row) => {
        const [combo, weight] = row.split(":");
        return [combo, (Number(weight) * readInputs.rangeWeightBasis) / 100];
      }),
    ),
    readInputs.ranges[i],
  );
}
const mediaNames = [
  "aces.svg",
  "riverline.svg",
  "guided-river.png",
  "hu-workbench-preview-2.png",
  "river-workbench-preview3.png",
  "riverline-product-tour.mp4",
  "riverline-product-tour.webp",
  "riverline-product-tour.en.vtt",
  "riverline-product-tour.zh.vtt",
  "case.json",
  "OOP.txt",
  "IP.txt",
  "share.png",
  "share-en.png",
  "input.webp",
  "ip.webp",
  "lib.webp",
  ...[
    showcase.hero,
    showcase.combo,
    showcase.full,
    showcase.poster,
    ...[...features, ...extras, ...showcase.actions].map((f) => f.shot),
  ].map((s) => s + ".webp"),
  ...["mp4", "zh.vtt", "en.vtt"].map((ext) => showcase.movie + "." + ext),
];
for (const name of mediaNames)
  assert(/^[a-z0-9.-]+\.(?:png|webp|svg|mp4|vtt|txt|json)$/i.test(name), name);
const allowed = new Set([
  ".nojekyll",
  "index.html",
  "en/index.html",
  "site.css",
  "site.js",
  "robots.txt",
  "sitemap.xml",
  "windows-installation.md",
  "quick-start.md",
  "examples/river-ranges.txt",
  ...mediaNames.map((n) => "media/" + n),
]);
function checkDirectory(dir = "") {
  assert(lstatSync(join("site", dir)).isDirectory());
  for (const item of readdirSync(join("site", dir), { withFileTypes: true })) {
    const path = dir + item.name;
    if (item.isDirectory()) {
      assert(["media", "en", "examples"].includes(path), path);
      checkDirectory(path + "/");
    } else {
      assert(
        item.isFile() && allowed.has(path),
        "Unexpected public file: " + path,
      );
      if (/\.(html|txt|xml|md|js|css|json)$/.test(path))
        assert(!read(path).includes("poker_coach"), path);
    }
  }
}
checkDirectory();
for (const path of allowed) {
  const file = lstatSync(join("site", path));
  assert(file.isFile() && (file.size > 0 || path === ".nojekyll"), path);
}
assert.match(release.sha256, /^[a-f0-9]{64}$/);
assert(release.bytes > 0);
const timings = (lang) =>
  read("media/" + showcase.movie + "." + lang + ".vtt")
    .split(/\r?\n/)
    .filter((line) => line.includes("-->"));
assert(timings("zh").length > 0);
assert.deepEqual(timings("en"), timings("zh"));
for (const language of ["", "en/"]) {
  const path = language + "index.html",
    page = read(path);
  assert.equal(
    page.split(zip).length - 1,
    2,
    "Download link and JSON-LD must agree",
  );
  assert.equal((page.match(/<h1>/g) || []).length, 1);
  assert(!page.includes("/releases/latest"));
  assert(!page.includes("riverline-releases/releases/download/"));
  const ids = [...page.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(ids.length, new Set(ids).size, "Duplicate id");
  const social = base + "media/share" + (language ? "-en" : "") + ".png";
  const meta = JSON.parse(page.match(/ld\+json">([^<]+)<\/script>/)[1]);
  assert.equal(meta.url, base + language);
  assert.equal(meta.downloadUrl, zip);
  assert.equal(meta.softwareVersion, release.tag);
  for (const target of [
    'rel="canonical" href="' + base + language + '"',
    'property="og:url" content="' + base + language + '"',
    'property="og:image" content="' + social + '"',
    'name="twitter:image" content="' + social + '"',
    'hreflang="en" href="' + base + 'en/"',
    'hreflang="zh-Hans" href="' + base + '"',
    'href="' + zip + '"',
    notes,
    dir + "SHA256.txt",
    release.sha256,
    repo + "/blob/main/site/quick-start.md",
    repo + "/blob/main/site/windows-installation.md",
    'preload="none"',
    "controls playsinline",
    showcase.movie + ".zh.vtt",
    showcase.movie + ".en.vtt",
    repo + "/issues/new?template=bug.yml",
    repo + "/issues/new?template=collaboration.yml",
    "GPU Beta",
    "NVIDIA",
    "CPython",
    "FP32",
    "CPU",
    ...(release.signed ? [] : [language ? "Unsigned" : "未签名"]),
  ])
    assert(page.includes(target), path + " missing " + target);
  for (const [, ref] of page.matchAll(
    /(?:href|src|poster|data-zoom|data-img)="([^"]+)"/g,
  )) {
    const url = new URL(ref, base + path);
    if (url.origin !== new URL(base).origin) {
      assert(
        url.href === repo || url.href.startsWith(repo + "/") ||
          url.href.startsWith(
            "https://github.com/tyRant-yun/riverline-releases/releases/tag/",
          ),
        ref,
      );
      if (ref.includes("/releases/download/"))
        assert([zip, dir + "SHA256.txt"].includes(ref));
      continue;
    }
    assert(url.href.startsWith(base), ref);
    const asset = url.pathname.slice(new URL(base).pathname.length);
    assert(
      allowed.has(asset.endsWith("/") || !asset ? asset + "index.html" : asset),
      ref,
    );
    if (ref.startsWith("#")) assert(ids.includes(ref.slice(1)), ref);
  }
  assert(read("sitemap.xml").includes("<loc>" + base + language + "</loc>"));
}
for (const a of showcase.actions)
  assert.equal(Number(a.call) + Number(a.fold), 100);
assert(read("robots.txt").includes(base + "sitemap.xml"));
assert(read("windows-installation.md").includes(zip));
for (const id of ["bug", "collaboration"])
  assert(lstatSync(".github/ISSUE_TEMPLATE/" + id + ".yml").isFile());
console.log(
  "Bilingual static site, release metadata, media, study inputs and local links verified.",
);
