import { brandAsset, shareAsset } from "./brand.mjs";
import { browserAsset } from "./browser-assets.mjs";
import {
  release as r,
  agentSetup,
  desktopCopy,
  base,
  repo,
} from "./content.mjs";
import { withdrawn, withdrawal } from "./withdrawal.mjs";
import { liveExample } from "./hero.mjs";
import { sample, catalog } from "./check-samples.mjs";
import {
  metadata,
  brand,
  locale,
  edition,
  assetPath,
  download,
  iconWin,
  play,
  arrow,
} from "./shell.mjs";
import { cardHtml, fmt, pct } from "../../site/strategy.js";
const notes = repo + "/releases/tag/" + r.tag;
const names = ["bb77", "river-lock"];
const [flop, river] = names.map((id) =>
  sample(id + "-root.json", catalog.cases[id].paths.root.sha256),
);
const chapters = [
  [0, "翻牌与范围", "Flop and ranges"],
  [8.5, "组合矩阵", "Combo matrix"],
  [16, "权益曲线", "Equity curves"],
  [22.8, "49 张转牌", "49 turns"],
  [28.1, "EV 构成", "EV breakdown"],
  [33.5, "助手草稿", "Coach draft"],
  [36.8, "存档练习", "Practice"],
];
const more = (href, label) =>
  `<a class="text-link" href="${href}">${label} <span aria-hidden="true">→</span></a>`;
function movie(en, t, media) {
  const title = t(
    "从一手牌，看懂整个范围",
    "See the whole range, one hand at a time",
  );
  return `<section id="film" class="wrap film-block" aria-labelledby="film-title">
  <div class="film-description"><p class="kicker">${t("产品短片", "Product film")}　/　00:48</p>
  <h2 id="film-title">${title}</h2>
  <p>${t("从对七出发，跟着行动线看权益、转牌报告与摊牌贡献，再把练习中的决定送回研究台。", "Start with pocket sevens. Follow equity, turn cards and showdown contributions, then bring a practice decision back to the workbench.")}</p>
  <p class="caption">${t("0.4.0 实机 · 普通话 · 中英字幕", "Recorded on 0.4.0 · Mandarin · EN / 中文 captions")}</p>
  <details><summary>${t("影片与在线案例的区别", "How the film differs from this study")}</summary>
  <p>${t("同一翻牌和尺度。影片用了部分权重范围，BB 的 77 权重为 25%。在线案例中列出的牌类均为满权重。报告路径为 5.63 bb 后跟注，练习里的 16.88 bb 是另一处决定。", "The board and bet sizes match. The film weights BB’s sevens at 25%. The sandbox uses full weights. The report follows a 5.63 bb bet and a call. Practice shows a different 16.88 bb decision.")}</p>
  <p>${t("影片里的转牌报告和 EV 构成读取了 0.3.8 生成的补充数值档。研究助手只展示提问草稿。", "The film reads turn and EV reports from an additional 0.3.8 value archive. The coach scene shows a draft question only.")}</p></details>
  ${more("sandbox/?case=bb77", t("研究同一翻牌", "Explore this flop"))}</div>
  <div class="cinema">
  <div class="screen"><a class="poster" id="play-film" href="${media}ranges.mp4" aria-label="${t("播放 48 秒宣传片", "Play the 48-second film")}"><img src="${media}ranges.jpg" width="1920" height="1080" alt="${t("两席范围的权益曲线", "Equity curves for both players")}" loading="lazy">
  <span>${play} ${t("播放短片", "Play film")}</span></a>
  <video id="film-player" controls playsinline preload="none" hidden aria-label="${title}">
  <track kind="captions" src="${media}ranges-en.vtt" srclang="en" label="English"${en ? " default" : ""}>
  <track kind="captions" src="${media}ranges-zh.vtt" srclang="zh" label="中文"></video></div>
  <div class="chapters" role="group" aria-label="${t("章节", "Chapters")}">${chapters.map(([at, zh, us]) => `<button data-time="${at}"><small>0:${String(Math.floor(at)).padStart(2, "0")}</small> ${t(zh, us)}</button>`).join("")}</div>
  <p id="play-issue" role="status" hidden>${t("此浏览器未能播放。", "Playback unavailable.")} <a href="${media}ranges.mp4">${t("打开原片", "Open MP4")}</a> · <a href="${media}ranges-${en ? "en" : "zh"}.vtt">${t("阅读字幕", "Read captions")}</a></p></div>
 </section>`;
}
function nativeHero(en,t,media){
 return `<figure class="native-preview"><iframe id="native-workbench" title="${t("固定解研究工作台","Fixed solution Research workbench")}" src="sandbox/?case=bb77&amp;embed=1" loading="eager"></iframe></figure>`;
}
function capabilities(t){
 const cards=[
 ["01",t("本地求解","Local solving"),t("CPU 与受支持的 NVIDIA GPU；在自己的电脑完成解算。","CPU and supported NVIDIA GPU solving on your own computer."),"windows/"],
 ["02",t("范围工作室","Range Studio"),t("构造并调整翻前范围，为翻后分析建模。","Build and edit preflop ranges for postflop studies."),"quick-start/"],
 ["03",t("策略与行动线","Strategy & action paths"),t("按花色组合检查频率、EV、权益，并沿已导出行动线研究转河牌。","Inspect combo frequencies, EV and equity, then follow exported turn and river branches."),"sandbox/?case=bb77"],
 ["04",t("锁点与对手偏离","Node locking"),t("比较同一牌局中原始策略与已预计算的对手偏离。","Compare original and precomputed opponent deviations."),"sandbox/?case=river-lock&node=bet&view=locked"],
 ["05",t("AI 教练","AI coach"),t("根据求解证据解释策略；桌面内置或通过 CLI/MCP 接入。","Discuss solver evidence in the built-in coach or through CLI/MCP."),"#guide"],
 ["06",t("练习与复盘","Practice & review"),t("从桌面练习的一次决策回到研究，重新审视牌局。","Revisit a desktop practice decision in the Research workbench."),"#film"],
 ];
 return `<section class="wrap capabilities" aria-labelledby="cap-title"><p class="kicker">${t("核心能力","CORE CAPABILITIES")}</p><h2 id="cap-title">${t("从求解、研究，到理解策略","From solving to understanding")}</h2><div class="cap-grid">${cards.map(([n,title,copy,href])=>`<a class="cap-card" href="${href.replaceAll("&","&amp;")}"><span>${n}</span><h3>${title}</h3><p>${copy}</p><b>${t("了解更多","Explore")} ↗</b></a>`).join("")}</div></section>`;
}
function intro(t) {
  const v = flop.original.rows[0].find((x) => x[0] === "7s7h");
  return `<section id="features" class="wrap studies" aria-labelledby="study-title">
 <p class="kicker">${edition(t)}　/　${t("互动研究", "Interactive studies")}</p>
 <h2 id="study-title">${t("换一个条件，策略怎么变？", "Change one thing. What moves?")}</h2>
 <p>${t("直接读两份本机 CPU 预计算结果。网页不上传牌谱，不运行求解，也不需要 API。", "Explore two precomputed CPU studies. No hand upload, browser solve or API key.")}</p>
 <div class="chapter-row"><div class="chapter-copy"><span class="index-no">01</span><div>
 <h3>${t("下得少，就差很多吗？", "Does a rare bet cost more?")}</h3>
 <p>${t("7♠7♥ 很少下 16.88 bb。固定后续策略，两种下注的期望值却只差约 ", "With 7♠7♥, the 16.88 bb bet is rare. Hold the continuation fixed and the bets differ by about ")}<b>${fmt(v[6][1] - v[6][2], 5)} bb</b>${t("。换成 7♠7♦ 再比较。", ". Now try 7♠7♦.")}</p>
 ${more("sandbox/?case=bb77&amp;combo=7s7h&amp;compare=7s7d", t("并排比较两个组合", "Compare two combos"))}
 </div></div>
 <div class="next-cards"><b>${t("下注 5.63 bb → 跟注 → 转牌", "Bet 5.63 bb → Call → Turn")}</b>
 <div class="turn-rows">${["2c", "Kc"]
   .map((c) => {
     const key = "turn-" + c.toLowerCase(),
       ref = catalog.cases.bb77.paths[key],
       x = sample("bb77-" + key + ".json", ref.sha256).original.frequencies[1];
     return `<a href="sandbox/?case=bb77&amp;node=${key}">${cardHtml(c)}<span class="mini-meter"><i style="width:${x * 100}%"></i></span><b>${pct(x)}</b> ↗</a>`;
   })
   .join("")}</div>
 <small>${t("转牌 BB 全范围下注频率", "BB range bet frequency on the turn")}</small> ${more("sandbox/?case=bb77&amp;node=to-turn", t("全部 49 张", "All 49 turns"))}
 </div></div>
 <div class="chapter-row" id="case"><div class="chapter-copy"><span class="index-no">02</span><div>
 <h3>${t("对手多弃牌，我怎么调？", "What if IP overfolds?")}</h3>
 <p>${t("在另一手 20 bb 的河牌局，IP 面对 15 bb 时，用原解权重把弃牌率提高 10 个百分点。重算后，先行动方会拿哪些新组合下注？", "In a separate 20 bb river study, add ten percentage points to IP’s fold rate facing 15 bb, using the original weights. Which hands does OOP start betting?")}</p>
 ${more("sandbox/?case=river-lock", t("对比原解与锁定结果", "Compare both solutions"))}
 </div></div>
 <div class="comparison-tease"><div>${river.board.map(cardHtml).join("")}</div>
 <p>${pct(river.original.frequencies[1], 2)} <span>→</span> ${pct(river.locked.frequencies[1], 2)}</p>
 <small>${t("OOP 首注频率 · 此假设仅适用该树与范围", "OOP opening bet frequency · specific to this tree and these ranges")}</small></div></div></section>`;
}

function install(t) {
  const copy = desktopCopy(t),
    notice = withdrawal(t);
  if (withdrawn)
    return `<section class="wrap get-desktop" id="download"><h2>${notice.status}</h2><p>${notice.problem} ${notice.safety} ${notice.stop}</p><a href="known-issues/">${t("恢复说明", "Recovery guidance")} →</a></section>`;
  return `<section class="wrap get-desktop" id="download">
 <p class="kicker">${r.platform}　/　${r.label}　/　${r.date}</p>
 <div class="install-line"><h2>${t("在自己的电脑上求解", "Solve on your computer")}</h2><a class="home-primary" href="${download}">${iconWin} ${t("下载 EXE", "Download EXE")} · ${fmt(r.bytes / 1e6)} MB</a></div>
 <p>${copy.runtime}</p><p>${copy.workspace}</p>
 <p class="install-links">${more("windows/", t("安装与校验", "Install and verify"))}${more(notes, t("更新说明", "Release notes"))}${more(assetPath + "SHA256.txt", "SHA256.txt")}</p>
 <details><summary>${t("校验 Windows 安装包与 Skill · EXE 未签名", "Verify the installer and skill · Unsigned EXE")}</summary>
 <p>${copy.publisher}</p><code>Get-FileHash .\\${r.file} -Algorithm SHA256<br>${r.sha256}</code><code>Get-FileHash .\\${r.skill} -Algorithm SHA256<br>${r.skillSha256}</code></details>
 <details><summary>${t("保存、重开与硬件支持", "Saving, reopening and hardware")}</summary>
 <p>${copy.reopen}</p><code>${copy.executable}</code><p>${copy.boundary}</p>
 <p>${t("v0.3.9 已撤回。请妥善保留原安装和研究文件。", "v0.3.9 was withdrawn. Keep your previous installation and studies intact.")} ${more("known-issues/", t("已知问题", "Known issues"))}</p></details></section>`;
}
export function renderHome(en) {
  const t = (zh, us) => (en ? us : zh),
    lang = t("zh-Hans", "en"),
    root = en ? "../" : "",
    media = root + "media/",
    loc = base + (en ? "en/" : "");
  const title = t(
    "AskSolver｜开源德州扑克翻后求解器与策略研究台",
    "AskSolver | Open-source postflop poker solver",
  );
  const desc = t(
    "下载本地德州扑克 GTO 求解器，或在线比较同一手牌的组合、下注频率和行动 EV，沿转牌报告与节点锁定查看策略变化。",
    "Download the free desktop poker solver or explore two solved hands online. Compare suit combinations, action EV, turn cards and node locks.",
  );
  const nav = [
    ["features", t("案例", "Studies")],
    ["film", t("宣传片", "Film")],
    ["guide", t("AI 接入", "AI tools")],
    ["download", t("安装", "Install")],
  ];
  const schema = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "AskSolver",
    url: loc,
    description: desc,
    operatingSystem: r.platform,
    applicationCategory: "EducationalApplication",
    sameAs: repo,
    image: base + "media/" + shareAsset(en),
    applicationSubCategory: "Postflop poker solver",
    isAccessibleForFree: true,
    ...(withdrawn
      ? {}
      : {
          softwareVersion: r.tag,
          downloadUrl: download,
          fileSize: r.bytes + " bytes",
          releaseNotes: notes,
          offers: {
            "@type": "Offer",
            price: 0,
            priceCurrency: "USD",
            url: download,
          },
        }),
  };
  const video = {
    "@context": "https://schema.org",
    "@type": "VideoObject",
    name: t(
      "AskSolver · 从一手牌，看懂整个范围",
      "AskSolver · From a hand to the entire range",
    ),
    description: t(
      "0.4.0 实机，含 0.3.8 生成的补充数值档。",
      "Recorded on 0.4.0 with an additional 0.3.8 value archive.",
    ),
    inLanguage: "zh-CN",
    duration: "PT48S",
    thumbnailUrl: base + "media/ranges.jpg",
    contentUrl: base + "media/ranges.mp4",
  };
  return `<!doctype html>
<html lang="${lang}"><head>
${metadata(en, "", title, desc)}
<link rel="help" type="text/plain" href="${root}llms.txt" title="AskSolver docs"><meta name="theme-color" content="#faf9f4">
<link rel="icon" href="${media + brandAsset}" type="image/svg+xml">
<link rel="stylesheet" href="${root}${browserAsset("strategy.css")}"><link rel="stylesheet" href="${root}${browserAsset("home.css")}">
<script type="module" src="${root}${browserAsset("site.js")}"></script>${withdrawn ? "" : `<script defer src="${root}${browserAsset("install.js")}"></script>`}
<script type="application/ld+json">${JSON.stringify(schema)}</script>
<script type="application/ld+json">${JSON.stringify(video)}</script>
</head>
<body class="home" id="top">
<a class="skip" href="#overview">${t("跳至主要内容", "Skip to content")}</a>
<header class="as-header"><div class="wrap head-row">
${brand(media, "#top")}
<nav id="nav" aria-label="${t("主导航", "Main menu")}">${nav.map(([k, x]) => `<a href="#${k}">${x}</a>`).join("")}<a href="quick-start/">${t("使用指南", "Quick start")}</a><a class="nav-github" href="${repo}">GitHub ${arrow}</a></nav>
${locale(en, en ? "../" : "en/")}<button aria-expanded="false" aria-label="${t("菜单", "Menu")}" aria-controls="nav" id="menu"><span></span><span></span></button></div></header>
<main>
<section class="wrap hero" id="overview">
<div class="hero-copy">
<p class="kicker"><i></i>${t("免费 · 开源 · 本地运行", "Free · Open source · Local")}</p>
<h1>${t("从策略，<br>到<span>理解</span>。", "Solve it.<br>Understand<br><span>why.</span>")}</h1>
<p class="lead">${t("开源、本地运行的德州扑克翻后求解器与 AI 教练。从建立范围到研究策略，再用真实的求解证据理解每个决策。", "An open-source local postflop poker solver and AI coach. Build your ranges, study strategies and understand each decision with real solver evidence.")}</p>
<div class="hero-actions">
${withdrawn ? `<a class="home-primary" href="windows/">${withdrawal(t).status}</a>` : `<a class="home-primary" href="${download}">${iconWin} ${t("下载桌面版", "Download desktop")}</a>`}
<a class="home-secondary" href="${repo}"><span aria-hidden="true">★</span> GitHub Star</a>
</div>
<p class="hero-version">${withdrawn ? withdrawal(t).safety : `${r.tag} · ${r.platform} · <a href="windows/">${t("安装校验", "Verify EXE")}</a>`}</p>
<div class="hero-explore"><a href="sandbox/?case=bb77">${t("在线体验", "Try fixed study")} ${arrow}</a><a href="#film" data-watch>${play} ${t("观看产品短片", "Watch film")}</a></div>
</div>
${nativeHero(en,t,media)}
</section>
${capabilities(t)}
${intro(t)}
<section class="wrap micro-study"><div><h2>${t("一手牌，一个问题","One hand, one question")}</h2><p>${t("先选择手牌，再进入完整研究工作台。","Select a combo, then open the full Research workbench.")}</p></div>${liveExample(t)}</section>
<div class="film-surface">${movie(en, t, media)}</div>
<section class="wrap extra" id="guide">
<div><p class="kicker">${t("可选接入", "Optional")}　/　CLI · MCP</p>
<h2>${t("带着问题回到这手牌", "Ask about the hand")}</h2></div>
<div><blockquote>${t("“BB 常下大注，为什么偏偏这手 77 用小注？”", "“BB usually bets big. Why does this combo of sevens bet small?”")}</blockquote>
<p>${t("查解、预检和 CPU 求解都可离线完成。可选用内置助手或通过 Skill、CLI、MCP 连接自己的 Agent。先授予只读访问，核对局面和来源后再决定是否授权计算。", "Inspect a study, run preflight and solve on CPU offline. Optionally connect the built-in coach or your own agent through the skill, CLI or MCP. Start with read access. Verify the spot and evidence before granting compute access.")}</p>
<p class="caption">${t("连接在线模型时，问题及所选上下文会发往配置的服务商。AI API 费用由服务商另计。", "Online models receive your question and selected context. AI API fees are billed separately by your provider.")}</p>
${more(repo + "/blob/main/docs/research-agent.md", t("研究接口文档", "Research interface guide"))}
${withdrawn ? "" : `<details><summary>${t("让 Agent 协助安装", "Install with an agent")}</summary>${agentSetup(t)}</details>`}
</div></section>
${install(t)}
<section class="wrap reading" id="evidence">
<h2>${t("继续研究", "Further reading")}</h2>
<div><p>${t("早期教学记录与实测，版本及数据以各文原始回执为准。", "Earlier studies and benchmarks. Each uses its own recorded version and evidence.")}</p>
<div class="read-links">${more("study-first-query/", t("河牌组合回执", "River combo receipt"))}${more("study-bb77/", t("对七的原始案例", "Original sevens study"))}${more("study-river-lock/", t("总频率锁定", "Aggregate lock"))}${more("study-gpu-benchmark/", t("GPU 首查", "First GPU query"))}${more("performance/", t("性能实测", "Benchmarks"))}</div>
<details><summary>${t("旧版实机画面与证据", "Earlier workbench and evidence")}</summary>
<p>${t("9♣6♠2♦A♣3♥ · 历史教学档回放，OOP 过牌 59.8%，7♥7♠ 过牌 98.1%。与在线两例各自独立。", "9♣6♠2♦A♣3♥ · An earlier study replay. OOP checks 59.8% of its range and 98.1% with 7♥7♠. Separate from both online studies.")}</p>
<a href="${media}workbench.webp"><img src="${media}workbench.webp" loading="lazy" alt="${t("历史河牌工作台", "Historical river workbench")}"></a>
<div class="read-links">${more(media + "evidence-panel.webp", t("证据面板", "Evidence panel"))}${more(media + "workbench-evidence.json", t("回执原文", "Receipt"))}</div>
</details></div></section>
</main>
<footer class="bottom"><div class="wrap">${brand(media, "#top")}<div><a href="${repo}/blob/main/LICENSE">AGPL-3.0</a><a href="${repo}/blob/main/docs/site-release.md">${t("分发记录", "Distribution")}</a><a href="known-issues/">${t("已知问题", "Known issues")}</a><a href="${repo}/issues/new?template=bug.yml">${t("反馈问题", "Report issue")}</a><a href="${repo}/issues/new?template=collaboration.yml">${t("合作", "Collaborate")}</a></div></div></footer>
</body></html>
`;
}
