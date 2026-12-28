import { checkSamples, sampleFiles } from "./site/check-samples.mjs";
import { shareAsset } from "./site/brand.mjs";
import { browserAsset, browserFiles } from "./site/browser-assets.mjs";
import { nativeSandboxFiles } from "./site/native-sandbox-assets.mjs";
// Run from the repository root. Local checks do not imply that Pages or the EXE are live.
import { benchmarkLinks } from "./site/performance.mjs";
import { slugs } from "./site/guides.mjs";
import { withdrawn } from "./site/withdrawal.mjs";
import { studySlugs } from "./site/study-guides.mjs";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, lstatSync, existsSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { packagedInstallGuide } from "../desktop/install-guide-version.mjs";
import {
  release,
  desktopWorkspace,
  agentGuide,
  skillFile,
  showcase,
  base,
  repo,
} from "./site/content.mjs";

execFileSync(process.execPath, ["scripts/site/build.mjs", "--check"], {
  stdio: "inherit",
});
assert.equal(base, "https://tyrant-yun.github.io/AskSolver/");
assert.equal(repo, "https://github.com/tyRant-yun/AskSolver");
const sourceGuide = readFileSync("INSTALL-AGENT.md", "utf8");
const sourceVersion = JSON.parse(readFileSync("package.json", "utf8")).version;
assert.equal(packagedInstallGuide(sourceGuide, sourceVersion), sourceGuide,
  "The candidate source guide must match its own packaged version");
const publicGuide = packagedInstallGuide(sourceGuide, release.tag.slice(1));
const dir = repo + "/releases/download/" + release.tag + "/";
const exe = dir + release.file;
const offline = release.offline && dir + release.offline.file;
assert.equal(Boolean(offline), /^v0\.[0-3]\./.test(release.tag), "Unexpected installer channel");
assert.equal(release.file, "AskSolver-" + release.tag.slice(1) + "-win-x64.exe");
if (offline) {
  assert.equal(release.offline.file, release.file.replace(".exe", "-offline.exe"));
  assert.match(release.offline.sha256, /^[a-f0-9]{64}$/);
  assert.notEqual(release.offline.sha256, release.sha256);
  assert(release.offline.bytes > release.bytes);
}
const runtimeChecks = offline ? [offline, "WebView2", release.offline.sha256] : ["CEF"];
assert.equal(typeof release.manualInstall, "boolean");
assert(Number.isSafeInteger(release.bytes) && release.bytes > 0);
const notes = repo + "/releases/tag/" + release.tag;
const read = (path) => readFileSync(join("site", path), "utf8");

function checkPaused(content, path, en) {
  assert(content.includes(en ? "v0.3.9 withdrawn" : "v0.3.9 已撤回"), path + " missing withdrawal");
  assert.doesNotMatch(content, /\/releases(?:[/"'#?)]|$)|INSTALL-AGENT|install\.js|install-prompt|copy-install|asksolver-research-[\d.]+\.zip|\.exe\b|SHA256\.txt|downloadUrl|手动下载|Download for Windows/i, path);
  if (!path.endsWith(".html") || /^(?:en\/)?(?:windows\/|known-issues\/)?index\.html$/.test(path)) {
    for (const term of ["PolicyV1", "GPU", en ? "VRAM" : "显存"])
      assert(content.includes(term), path + " missing " + term);
  }
}
const evidence = JSON.parse(read("media/workbench-evidence.json"));
assert.equal(evidence.build.dirty, false);
assert.match(evidence.build.productCommit, /^[0-9a-f]{40}$/);
assert.match(evidence.studyId, /^[0-9a-f]{64}$/);
assert.equal(evidence.scope, "complete-subtree");
assert.equal(evidence.board.length, 5);
assert.match(evidence.combo, /^(?:[2-9TJQKA][cdhs]){2}$/);
for (const values of [evidence.comboStrategy, evidence.rangeFrequencies]) {
  assert.equal(values.length, evidence.actions.length);
  assert(values.every((p) => Number.isFinite(p) && p >= 0 && p <= 1));
  assert(Math.abs(values.reduce((sum, p) => sum + p, 0) - 1) < 1e-6);
}
assert.equal(evidence.actionEv.length, evidence.actions.length);
assert(evidence.actionEv.every(Number.isFinite));
for (const path of ["index.html", "en/index.html"]) {
  const html = read(path);
  for (const image of ["workbench.webp", "evidence-panel.webp", "workbench-evidence.json"]) assert(html.includes(image));
  const check = evidence.actions.indexOf("check");
  assert(check >= 0);
  assert(html.includes((100 * evidence.comboStrategy[check]).toFixed(1) + "%"));
  assert(html.includes((100 * evidence.rangeFrequencies[check]).toFixed(1) + "%"));
}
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
checkSamples();
const mediaNames = [
  "ranges.jpg", "ranges.mp4", "ranges-en.vtt", "ranges-zh.vtt",
  "aces.svg", "asksolver.svg", "case.json", "OOP.txt", "IP.txt", "workbench.webp", "evidence-panel.webp", "workbench-evidence.json",
  "share.png", "share-en.png", showcase.hero + ".webp", showcase.combo + ".webp",
];
for (const name of mediaNames)
  assert(/^[a-z0-9.-]+\.(?:png|jpg|webp|svg|mp4|vtt|txt|json)$/i.test(name), name);
const signedFeed = "notices/v1/feed.json";
const includesFeed = existsSync(join("site",signedFeed));
const deploy=process.argv.includes("--deploy"), publishNotice=process.argv.includes("--publish-notice");
if(publishNotice&&!deploy)throw Error("Explicit --publish-notice requires --deploy");
const noticePolicy = JSON.parse(readFileSync("runtime/notice-production.json", "utf8"));
if (includesFeed || noticePolicy.stage !== "disabled" || deploy)
  execFileSync(process.execPath, ["--import","tsx","scripts/verify-notices.ts",deploy?(publishNotice?"--prepare-publication":"--prepare-deploy"):"--local",join("site",signedFeed)], {stdio:"inherit"});
const nativeDirs=new Set(nativeSandboxFiles().flatMap(file=>{const parts=file.split("/");return parts.slice(0,-1).map((_,i)=>parts.slice(0,i+1).join("/"));}));
const allowed = new Set([
  ...(includesFeed ? [signedFeed] : []),
  ".nojekyll",
  "index.html",
  "en/index.html",
  ...slugs.flatMap((slug) => [slug + "index.html", "en/" + slug + "index.html"]),
  "llms.txt",
  "site.css", "home.css", "strategy.css", "strategy.js", "sandbox.js",
  ...sampleFiles.map(f=>"samples/"+f),
  "site.js",
  "install.js",
  ...browserFiles(),
  ...nativeSandboxFiles(),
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
      assert(
        [
          "media",
          "en",
          "samples",
          "examples",
          ...(includesFeed ? ["notices","notices/v1"] : []),
          ...slugs.flatMap((slug) => [slug.slice(0, -1), "en/" + slug.slice(0, -1)]),
        ].includes(path)||nativeDirs.has(path),
        path,
      );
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
const titles = new Set(),
  descriptions = new Set();
assert.match(release.file, /^AskSolver-[\d.]+-win-x64\.exe$/);
assert.equal((read("sitemap.xml").match(/<loc>/g) || []).length, 2 * (1 + slugs.length));
for (const language of ["", "en/"]) {
  for (const slug of ["", ...slugs]) {
    const path = language + slug + "index.html",
      page = read(path);
    const loc = base + language + slug;
    const ids = [...page.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(ids.length, new Set(ids).size, path);
    titles.add(page.match(/<title>([^<]+)<\/title>/)[1]);
    descriptions.add(page.match(/name="description" content="([^"]+)"/)[1]);
    assert.equal((page.match(/<h1>/g) || []).length, 1);
    for (const target of [
      'rel="canonical" href="' + loc + '"',
      'property="og:url" content="' + loc + '"',
      'hreflang="zh-Hans" href="' + base + slug + '"',
      'hreflang="en" href="' + base + "en/" + slug + '"',
      'hreflang="x-default" href="' + base + slug + '"',
      'name="robots" content="max-image-preview:large"',
    ])
      assert(page.includes(target), path + " missing " + target);
    assert(read("sitemap.xml").includes("<loc>" + loc + "</loc>"));
    assert(!/preview\.4|ReleaseCandidate\.exe|Download Windows ZIP/.test(page));
    if (withdrawn) checkPaused(page, path, !!language);
    const data = [...page.matchAll(/ld\+json">([^<]+)<\/script>/g)].map((m) =>
      JSON.parse(m[1]),
    );
    if (slug === "performance/") {
      for (const value of [
        ...benchmarkLinks,
        "11.162",
        "2.401",
        "508.57",
        "1,580.67",
      ])
        assert(page.includes(value), path + " missing " + value);
    }
    if (studySlugs.includes(slug)) {
      for (const id of ["spot", "compare", "interpret", "verify"]) assert(ids.includes(id), path + " missing " + id);
    }
    if (slug) {
      assert.equal(data[0]["@type"], "BreadcrumbList");
      assert.equal(data[0].itemListElement.at(-1).item, loc);
      if (slug === "windows/" && !withdrawn)
        for (const target of [exe, ...runtimeChecks, release.sha256, dir + "SHA256.txt"])
          assert(page.includes(target));
    } else {
      assert.equal(data.length, 2);
      assert.equal(data[1]["@type"],"VideoObject");
      assert.equal(data[1].contentUrl,base+"media/ranges.mp4");
      assert.equal(data[0]["@type"], "SoftwareApplication");
      assert.match(page, /<video (?=[^>]*preload="none")(?![^>]*\bsrc=)(?![^>]*autoplay)[^>]+>/);
      assert(page.includes("data-time=") && page.includes("ranges-en.vtt") && page.includes("ranges-zh.vtt"));
    }
    for (const [, ref] of page.matchAll(
      /(?:href|src|poster|data-zoom|data-img)="([^"]+)"/g,
    )) {
      const url = new URL(ref, base + path);
      if (url.origin !== new URL(base).origin) {
        assert(
          url.href === repo || [repo + "-Core", repo + "-Bot"].includes(url.href) ||
            url.href.startsWith(repo + "/") ||
            (slug === "performance/" && benchmarkLinks.includes(url.href)) ||
            (slug === "study-gpu-benchmark/" && ["paper.zh-CN.md", "README.md"].some((name) => url.href === repo + "-Core/blob/277d4a1d0a33339a4708668a37a45bee253cea53/benchmarks/tts/w4/" + name)),
          ref,
        );
        if (ref.includes("/releases/download/"))
          assert([exe, offline, dir + skillFile, dir + "SHA256.txt"].includes(ref));
        continue;
      }
      assert(url.href.startsWith(base), ref);
      const asset = url.pathname.slice(new URL(base).pathname.length);
      assert(
        allowed.has(
          asset.endsWith("/") || !asset ? asset + "index.html" : asset,
        ),
        ref,
      );
      if (ref.startsWith("#")) assert(ids.includes(ref.slice(1)), ref);
    }
  }

  const path = language + "index.html",
    page = read(path);
  assert.equal(
    page.split('href="' + exe + '"').length - 1,
    withdrawn ? 0 : 2,
    "Visible installer count must match the distribution state",
  );
  assert.equal((page.match(/<h1>/g) || []).length, 1);
  assert(!page.includes("/releases/latest"));
  assert(page.includes(repo + "/blob/main/docs/site-release.md"));
  for (const slug of studySlugs) assert(page.includes('href="' + slug + '"'), path + " missing content entry " + slug);
  if (!withdrawn) {
    for (const html of [page, read(language + "windows/index.html")]) {
      for (const link of [agentGuide, dir + skillFile, browserAsset("install.js")]) assert(html.includes(link));
      const prompt = html.match(/<code id="install-prompt">([^<]+)<\/code>/)[1];
      assert(publicGuide.includes("> " + prompt));
      assert(readFileSync(language ? "README.en.md" : "README.md", "utf8").includes(agentGuide), "README must lead to the same tagged install instructions");
    }
    if (release.manualInstall) {
      for (const html of [page, read(language + "windows/index.html")]) {
        if (release.delta) {
          assert(html.includes(language ? "For a first installation, download the EXE" : "首次安装请下载 EXE"));
          assert(html.includes(release.delta.baseTag));
          assert(html.includes(language ? "signed delta" : "签名增量"));
          assert(html.includes(desktopWorkspace((zh, us)=>language?us:zh, release)));
          if (release.tag === "v0.5.0" && release.delta.baseTag === "v0.4.0") {
            assert(html.includes(language ? "must use the full update" : "请使用完整更新包"));
            assert(html.includes(language ? "updater adds signed delta support" : "更新器新增签名增量支持"));
          }
          assert(html.includes(language ? "do not upgrade to DesktopV1 automatically" : "不会自动升级到 DesktopV1"));
        } else {
          assert(html.includes(language ? "download the EXE manually" : "手动下载 EXE"));
          assert(html.includes(language ? "delta updates" : "增量更新"));
        }
      }
    }
  }
  const social = base + "media/" + shareAsset(!!language);
  const meta = JSON.parse(page.match(/ld\+json">([^<]+)<\/script>/)[1]);
  assert.equal(meta.url, base + language);
  assert.equal(meta.isAccessibleForFree, true);
  if (withdrawn) {
    for (const key of ["downloadUrl", "softwareVersion", "fileSize", "releaseNotes", "offers"])
      assert(!Object.hasOwn(meta, key), path + " advertises " + key);
  } else {
    assert.equal(meta.downloadUrl, exe);
    assert.equal(meta.softwareVersion, release.tag);
    assert.deepEqual(meta.offers, {
      "@type": "Offer", price: 0, priceCurrency: "USD", url: exe,
    });
  }
  const heroActions = page.match(/<div class="hero-actions">([\s\S]*?)<\/div>/)?.[1];
  assert(heroActions?.includes('class="home-primary" href="' + (withdrawn ? 'windows/' : exe) + '"'), path);
  assert(heroActions?.includes('class="home-secondary" href="' + repo + '"'), path);
  assert(page.includes('src="sandbox/?case=bb77&amp;embed=1"'),path);
  assert(page.includes('class="nav-github" href="' + repo + '"'), path);
  const explore=page.match(/<div class="hero-explore">([\s\S]*?)<\/div>/)?.[1];
  assert(explore?.includes('href="sandbox/?case=bb77"') && explore.includes('href="#film"'),path);
  assert(page.indexOf(heroActions)<page.indexOf(explore),path);
  assert(page.includes(language ? "AI API fees are billed separately" : "AI API 费用由服务商另计"), path);
  assert(!/aggregateRating|"review"/.test(page), path + " must not claim reviews");
  for (const target of [
    'rel="canonical" href="' + base + language + '"',
    'property="og:url" content="' + base + language + '"',
    'property="og:image" content="' + social + '"',
    'name="twitter:image" content="' + social + '"',
    'hreflang="en" href="' + base + 'en/"',
    'hreflang="zh-Hans" href="' + base + '"',
    'href="performance/"',
    ...(withdrawn ? [] : [
      'href="' + exe + '"', notes, dir + "SHA256.txt", release.sha256, ...runtimeChecks,
      "NVIDIA", "CPython", "FP32",
      ...(release.signed ? [] : [language ? "Unsigned" : "未签名"]),
    ]),
    'href="quick-start/"',
    'href="windows/"',
    repo + "/issues/new?template=bug.yml",
    repo + "/issues/new?template=collaboration.yml",
    "GPU Beta",
    "CPU",
  ])
    assert(page.includes(target), path + " missing " + target);
  assert(read("sitemap.xml").includes("<loc>" + base + language + "</loc>"));
}
for (const [, href] of read("llms.txt").matchAll(/\]\((https:\/\/[^)]+)\)/g)) {
  if (href.startsWith(base))
    assert(allowed.has(href.slice(base.length) + "index.html"), href);
  else if (href.startsWith(repo + "/blob/main/"))
    assert(lstatSync(href.slice((repo + "/blob/main/").length)).isFile(), href);
  else
    assert(
      [agentGuide, repo + "/releases/latest", repo + "-Bot", repo + "-Core"].includes(
        href,
      ),
      href,
    );
}
assert.equal(titles.size, 2 * (1 + slugs.length));
assert.equal(descriptions.size, 2 * (1 + slugs.length));
for (const a of showcase.actions)
  assert.equal(Number(a.call) + Number(a.fold), 100);
assert(read("robots.txt").includes(base + "sitemap.xml"));
if (withdrawn) {
  checkPaused(read("windows-installation.md"), "windows-installation.md", false);
  checkPaused(read("windows-installation.md"), "windows-installation.md", true);
  checkPaused(read("llms.txt"), "llms.txt", true);
} else {
  for (const target of [exe, ...(offline ? [offline, "WebView2"] : ["DesktopV1", "CEF"])])
    assert(read("windows-installation.md").includes(target));
}
for (const path of ["README.md", "README.en.md", "docs/site-release.md"]) {
  const doc = readFileSync(path, "utf8");
  assert(
    !/github\.com\/tyRant-yun\/(?:riverline-releases|poker_coach)\b/i.test(doc),
    path,
  );
  if (path.startsWith("README")) {
    if (withdrawn) checkPaused(doc, path, path === "README.en.md");
    else {
      for (const link of [exe, offline, dir + skillFile, agentGuide, dir + "SHA256.txt", notes].filter(Boolean))
        assert(doc.includes(link), path + " missing " + link);
    }
  } else {
    if (withdrawn) {
      assert(doc.includes("v0.3.9 已撤回"));
      for (const link of [dir, agentGuide, notes]) assert(!doc.includes(link), path + " still lists " + link);
    }
    for (const n of [2, 3, 4])
      assert(doc.includes(repo + "/releases/tag/v0.1.0-preview." + n));
  }
}
for (const id of ["bug", "collaboration"])
  assert(lstatSync(".github/ISSUE_TEMPLATE/" + id + ".yml").isFile());
console.log(
  "Bilingual static site, release metadata, media, study inputs and local links verified.",
);
