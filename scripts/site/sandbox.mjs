import { studySummary } from "./case-readings.mjs";
import { metadata, download } from "./shell.mjs";
import { withdrawn, release, base, repo } from "./content.mjs";
import { brandAsset } from "./brand.mjs";
import { nativeSandboxManifest } from "./native-sandbox-assets.mjs";
export function sandbox(en) {
  const t = (zh, us) => (en ? us : zh),
    root = en ? "../../" : "../",
    bundle = nativeSandboxManifest().current;
  const assets = root + "sandbox-assets/" + bundle.id + "/";
  const title = t(
    "单挑 3-bet 底池在线复盘｜AskSolver 策略工作台",
    "Interactive HU 3-bet pot | AskSolver postflop study",
  );
  const desc = t(
    "在 Q♠ 8♥ 4♦ 上比较 49 张转牌，查看具体组合的下注频率、权益和行动 EV。网页使用预计算解，自定义求解需桌面版。",
    "Explore a solved Q♠ 8♥ 4♦ flop and 49 turns. Compare combo frequencies, equity and action EV in the browser. Custom solves run on desktop.",
  );
  const crumb = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: "AskSolver",
        item: base + (en ? "en/" : ""),
      },
      {
        "@type": "ListItem",
        position: 2,
        name: title,
        item: base + (en ? "en/" : "") + "sandbox/",
      },
    ],
  };
  const releaseUrl = withdrawn
    ? root + (en ? "en/" : "") + "windows/"
    : repo + "/releases/tag/" + release.tag;
  return `<!doctype html>
<html lang="${t("zh-Hans", "en")}" data-product-appearance="coral" data-locale-choice="${t("zh-CN", "en")}" data-withdrawn="${withdrawn ? "true" : "false"}" data-samples="${assets}samples/" data-release="${releaseUrl}" data-download="${withdrawn ? releaseUrl : download}"><head>
${metadata(en, "sandbox/", title, desc)}
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; worker-src 'none'; base-uri 'none'; form-action 'none'">
<script type="application/ld+json">${JSON.stringify(crumb)}</script>
<link rel="icon" href="${root}media/${brandAsset}"><link rel="stylesheet" href="${assets + bundle.css}">
<style>
body:has(#root>.study-summary){min-width:0}
.study-summary{box-sizing:border-box;max-width:44rem;height:100%;overflow:auto;margin:auto;padding:2rem 5%;font:1rem/1.65 system-ui,sans-serif;color:#202824;background:#fcfaf4}
.study-summary h1{font-size:1.7rem;line-height:1.25}.study-summary h2{font-size:1.2rem}
.study-summary p{margin:1rem 0}.study-summary a{color:#96351e;text-decoration:underline}
.study-summary table{width:100%;font-variant-numeric:tabular-nums}.study-summary th,.study-summary td{text-align:left;padding:.35em;border-bottom:1px solid #ddd}
</style>
<script type="module" src="${assets + bundle.js}"></script></head>
<body><div id="root">${withdrawn ? `<h1>${title}</h1><a href="${releaseUrl}">${t("v0.3.9 已撤回", "v0.3.9 withdrawn")}</a>` : studySummary(t)}</div></body></html>
`;
}
