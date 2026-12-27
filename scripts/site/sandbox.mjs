import { metadata, brand, locale, edition, download } from "./shell.mjs";
import { withdrawn, release, base } from "./content.mjs";
import { brandAsset } from "./brand.mjs";
import { browserAsset } from "./browser-assets.mjs";

export function sandbox(en) {
  const t = (zh, us) => en ? us : zh;
  const root = en ? "../../" : "../";
  const url = base + (en ? "en/" : "") + "sandbox/";
  const title = t("已解牌局沙盒 · AskSolver", "Solved hand sandbox · AskSolver");
  const desc = t("比较固定解中的真实组合、行动 EV、后续公共牌和锁点变化。", "Compare combos, action EV, runouts and node locks from two saved solutions.");
  const crumb = {"@context":"https://schema.org","@type":"BreadcrumbList",itemListElement:[
    {"@type":"ListItem",position:1,name:"AskSolver",item:new URL("../",url).href},
    {"@type":"ListItem",position:2,name:title,item:url}]};
  return `<!doctype html>
<html lang="${t("zh-Hans","en")}"><head>
${metadata(en, "sandbox/", title, desc)}
<link rel="icon" href="${root}media/${brandAsset}"><link rel="stylesheet" href="${root}${browserAsset("strategy.css")}">
<script type="application/ld+json">${JSON.stringify(crumb)}</script><script type="module" src="${root}${browserAsset("sandbox.js")}"></script></head>
<body class="reader"><a class="skip" href="#study">${t("跳到牌局","Skip to study")}</a>
<header class="as-header"><div class="wrap head-row">${brand(root+"media/","../")}${locale(en,en?"../../sandbox/":"../en/sandbox/")}</div></header>
<main class="wrap" id="study"><p class="kicker">${edition(t)} · ${t("固定解沙盒","Fixed solution sandbox")}</p>
<h1>${t("读一手已解牌局","Explore a solved hand")}</h1>
<nav class="tabs" aria-label="${t("选择案例","Choose a study")}"><a href="?case=bb77">${t("翻牌 · 对七","Flop · Pocket sevens")}</a><a href="?case=river-lock">${t("河牌 · 锁点","River · Node lock")}</a></nav>
<div role="status" id="notice"></div><div id="result" aria-busy="true"><p>${t("选择上方案例，读取相应节点。","Choose a study to read its saved node.")}</p></div>
<noscript>${t("启用 JavaScript 以交互浏览。可直接下载下方公开输入。","Enable JavaScript for interactive results, or open the public inputs below.")}</noscript>
<section class="reproduce" id="reproduce"><h2>${t("在桌面复现","Reproduce on desktop")}</h2>
<p>${t("改变尺度、范围或锁点需要建立新树并重新求解。下载对应公开输入，新建研究，复制两席范围、牌面、底池、有效后手、逐街尺度及计算参数，预检后开始 CPU 分析并保存。网页不会自动打开桌面存档。","New sizes, ranges or locks require a fresh solve. Open the matching public input, create a study and copy both ranges, board, pot, effective stacks, street menus and compute settings. Run preflight, then start and save the CPU analysis.")}</p>
<div class="tabs"><a href="${root}samples/bb77.input.json">BB 77 · JSON</a><a href="${root}samples/river-lock.input.json">River lock · JSON</a><a href="${withdrawn?"../windows/":download}">${t("桌面版","Desktop")} · ${release.tag}</a></div></section>
</main></body></html>\n`;
}
