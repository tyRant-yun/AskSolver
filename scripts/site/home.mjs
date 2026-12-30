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
const readSpot = key => {
  const ref=catalog.cases.astra.paths[key];
  return sample("astra-"+ref.file+".json",ref.sha256)[key];
};
const chapters = [
  [4, "49 张转牌", "49 turns"],
  [10, "KJ 的花色", "KJ by suit"],
  [15, "到达率", "Reach"],
  [18, "权益曲线", "Equity curves"],
  [21, "EV 构成", "EV breakdown"],
  [24, "范围与尺度", "Ranges and sizing"],
  [28, "求解性能", "Performance"],
  [35.7, "锁定 KJ", "Lock KJ"],
  [45, "对九跟注", "Calling with 99"],
];
const more = (href, label) =>
  `<a class="text-link" href="${href}">${label} <span aria-hidden="true">→</span></a>`;
function movie(en, t, media) {
  const title = t(
    "从一手牌，看懂整个范围",
    "See the whole range, one hand at a time",
  );
  return `<section id="film" class="wrap film-block" aria-labelledby="film-title">
  <div class="film-description"><p class="kicker">${t("产品短片", "Product film")}　/　00:54</p>
  <h2 id="film-title">${title}</h2>
  <p>${t("转牌发出 A♣，同样是 KJ，为什么换个花色就改变了打满池的频率？再把对手河牌的 KJ 锁成一半过牌、一半全下，看看对九还该不该跟。", "The A♣ turns. Why does KJ bet full pot more often in some suits? Then lock every river KJ to check half the time and jam half the time. Can pocket nines call now?")}</p>
  <p class="caption">${t("普通话 · 中英字幕 · 桌面实录与网页演示", "Mandarin · English and Chinese captions · Desktop and web footage")}</p>
  <details><summary>${t("影片、在线案例与配乐", "Footage, online study and music")}</summary>
  <p>${t("同一份 HU 3-bet 解，翻牌底池 20 bb，有效后手 90 bb。网页版可点开翻牌和转牌。河牌、AI 和 Node Lock 实验需要桌面版。","The same heads-up 3-bet pot starts with 20 bb and 90 bb behind. Explore the flop and turn online. River analysis, AI and Node Lock experiments use the desktop app.")}</p>
  <p>${t("桌面实录来自 #188–191 期间的构建，网页案例导出自 0.5.3。片中性能数字限于所示测试。","Desktop footage spans builds from PRs #188–191. The web sample was exported with 0.5.3. Performance figures apply to the benchmarks shown.")} ${more(media+"film-credits.txt", t("配乐与许可", "Music credits and licenses"))}</p></details>
  ${more("sandbox/?case=astra", t("研究同一翻牌", "Explore this flop"))}</div>
  <div class="cinema">
  <div class="screen"><a class="poster" id="play-film" href="${media}ranges.mp4" aria-label="${t("播放 54 秒宣传片", "Play the 54-second film")}"><img src="${media}ranges.jpg" width="1920" height="1080" alt="${t("两席范围的权益曲线", "Equity curves for both players")}" loading="lazy">
  <span>${play} ${t("播放短片", "Play film")}</span></a>
  <video id="film-player" controls playsinline preload="none" hidden aria-label="${title}">
  <track kind="captions" src="${media}ranges-en.vtt" srclang="en" label="English"${en ? " default" : ""}>
  <track kind="captions" src="${media}ranges-zh.vtt" srclang="zh" label="中文"></video></div>
  <div class="chapters" role="group" aria-label="${t("章节", "Chapters")}">${chapters.map(([at, zh, us]) => `<button data-time="${at}"><small>0:${String(Math.floor(at)).padStart(2, "0")}</small> ${t(zh, us)}</button>`).join("")}</div>
  <p id="play-issue" role="status" hidden>${t("此浏览器未能播放。", "Playback unavailable.")} <a href="${media}ranges.mp4">${t("打开原片", "Open MP4")}</a> · <a href="${media}ranges-${en ? "en" : "zh"}.vtt">${t("阅读字幕", "Read captions")}</a></p></div>
 </section>`;
}
function nativeHero(en,t,media){
 return `<figure class="native-preview"><iframe id="native-workbench" title="${t("固定解研究工作台","Fixed solution Research workbench")}" src="sandbox/?case=astra&amp;embed=1" loading="eager"></iframe></figure>`;
}
function capabilities(t){
 const cards=[
 ["01",t("本地求解","Local solving"),t("CPU 与受支持的 NVIDIA GPU；在自己的电脑完成解算。","CPU and supported NVIDIA GPU solving on your own computer."),"cpu-vs-gpu/"],
 ["02",t("范围工作室","Range Studio"),t("构造并调整翻前范围，为翻后分析建模。","Build and edit preflop ranges for postflop studies."),"quick-start/"],
 ["03",t("策略与行动线","Strategy & action paths"),t("按花色组合检查频率、EV、权益，并逐张比较转牌策略。","Inspect combo frequencies, EV and equity, then compare turn cards."),"sandbox/?case=astra"],
 ["04",t("锁点与对手偏离","Node locking"),t("在桌面版锁定行动频率，另存实验并比较策略变化。","Lock action frequencies and compare a separate experiment on desktop."),"node-locking/"],
 ["05",t("AI 教练","AI coach"),t("根据求解证据解释策略；桌面内置或通过 CLI/MCP 接入。","Discuss solver evidence in the built-in coach or through CLI/MCP."),"#guide"],
 ["06",t("练习与复盘","Practice & review"),t("从桌面练习的一次决策回到研究，重新审视牌局。","Revisit a desktop practice decision in the Research workbench."),"#film"],
 ];
 return `<section class="wrap capabilities" aria-labelledby="cap-title"><p class="kicker">${t("核心能力","CORE CAPABILITIES")}</p><h2 id="cap-title">${t("从求解、研究，到理解策略","From solving to understanding")}</h2><div class="cap-grid">${cards.map(([n,title,copy,href])=>`<a class="cap-card" href="${href.replaceAll("&","&amp;")}"><span>${n}</span><h3>${title}</h3><p>${copy}</p><b>${t("了解更多","Explore")} ↗</b></a>`).join("")}</div></section>`;
}
function intro(t) {
  const v = readSpot("1-1-ac").original.rows[0].find(x=>x[0]==="7s7h");
  return `<section id="features" class="wrap studies" aria-labelledby="study-title">
 <p class="kicker">${edition(t)}　/　${t("互动研究", "Interactive studies")}</p>
 <h2 id="study-title">${t("换一个条件，策略怎么变？", "Change one thing. What moves?")}</h2>
 <p>${t("BB 对 BTN，翻牌 Q♠ 8♥ 4♦，底池 20 bb，有效后手 90 bb。选择一手牌，从翻牌走到转牌。","BB vs BTN on Q♠ 8♥ 4♦. Start with 20 bb in the pot and 90 bb behind. Pick a hand and play through the turn.")}</p>
 <div class="chapter-row"><div class="chapter-copy"><span class="index-no">01</span><div>
 <h3>${t("下得少，就差很多吗？", "Does a rare bet cost more?")}</h3>
 <p>${t("转牌 A♣，7♠7♥ 有 83.36% 的时候过牌。打 40% 底池，EV 却只少了约 ","On A♣, 7♠7♥ checks 83.36% of the time. Betting 40% pot gives up only about ")}<b>${fmt(v[6][0]-v[6][1],3)} bb</b>${t("。",".")}</p>
 ${more("sandbox/?case=astra&amp;node=1-1-ac&amp;combo=7s7h",t("比较过牌和小注","Compare check and bet"))}
 </div></div>
 <div class="next-cards"><b>${t("翻牌下注 33% 底池 → 跟注","Bet 33% pot → Call")}</b>
 <div class="turn-rows">${["Ac","2c","Kc"].map(c=>{
 const key="1-1-"+c.toLowerCase(),x=1-readSpot(key).original.frequencies[0];
 return `<a href="sandbox/?case=astra&amp;node=${key}">${cardHtml(c)}<span class="mini-meter"><i style="width:${100*x}%"></i></span><b>${pct(x)}</b> ↗</a>`;
 }).join("")}</div>
 <small>${t("BB 全范围转牌下注频率","BB range bet frequency")}</small> ${more("sandbox/?case=astra&amp;node=1-1",t("全部 49 张转牌","All 49 turns"))}
 </div></div>
 <div class="chapter-row" id="case"><div class="chapter-copy"><span class="index-no">02</span><div>
 <h3>${t("明明有四成权益，为什么还要弃？","Why fold with 40% equity?")}</h3>
 <p>${t("转牌过牌后，BTN 打满池。跟完还有一轮行动。换成 9♦9♠，看看跟注和弃牌还差多少。","BB checks and BTN bets pot. There is still a river to play. Switch to 9♦9♠ and compare calling with folding.")}</p>
 ${more("sandbox/?case=astra&amp;node=1-1-ac-0-2&amp;combo=7s7h&amp;compare=9d9s", t("对照 77 和 99","Compare 77 and 99"))}　${more("equity-vs-ev/", t("拆解跟注 EV","Read call EV"))}
 </div></div>
 <div class="comparison-tease"><div>${["Qs","8h","4d","Ac"].map(cardHtml).join("")}</div>
 <p>40.84% <span>→</span> −1.85 bb</p>
 <small>${t("7♠7♥ 权益与跟注 EV · 固定后续策略","7♠7♥ equity and call EV · fixed continuation")}</small></div></div></section>`;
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
    "AskSolver｜免费开源的德州扑克翻后求解器与 AI 复盘",
    "AskSolver | Free open-source postflop poker solver for Windows",
  );
  const desc = t(
    "在 Windows 本地求解双人德州扑克翻后策略，自定义范围和下注树，用 AI 核对行动 EV。在线体验一手预计算的 3-bet 底池，无需安装。",
    "Solve heads-up Hold’em spots locally on Windows. Set ranges and bet sizes, inspect EV with an AI coach, or explore a precomputed hand in your browser.",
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
    "@id": base + "#software",
    name: "AskSolver",
    url: loc,
    mainEntityOfPage: loc,
    license: repo + "/blob/main/LICENSE-SCOPE.md",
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
      "从 KJ 的花色到对九的跟注 EV，跟随一手 HU 3-bet 底池体验 AskSolver。",
      "Explore KJ by suit and the EV of calling with pocket nines in a heads-up 3-bet pot.",
    ),
    inLanguage: "zh-CN",
    duration: "PT54S",
    // First Pages upload of this film (7733f4f), independent of future installers.
    uploadDate: "2026-12-29T17:32:57+08:00",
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
<nav id="nav" aria-label="${t("主导航", "Main menu")}">${nav.map(([k, x]) => `<a href="#${k}">${x}</a>`).join("")}<a href="learn/">${t("学习中心", "Learn")}</a><a class="nav-github" href="${repo}">GitHub ${arrow}</a></nav>
${locale(en, en ? "../" : "en/")}<button aria-expanded="false" aria-label="${t("菜单", "Menu")}" aria-controls="nav" id="menu"><span></span><span></span></button></div></header>
<main>
<section class="wrap hero" id="overview">
<div class="hero-copy">
<p class="kicker"><i></i>${t("免费 · 开源 · 本地运行", "Free · Open source · Local")}</p>
<h1>${t("从策略，<br>到<span>理解</span>。", "Solve it.<br>Understand<br><span>why.</span>")}</h1>
<p class="lead">${t("在本机研究双人德州扑克翻后策略。自己设定范围和下注尺度，再让 AI 对照求解结果解释每个决策。", "A local solver for heads-up Hold’em. Set ranges and bet sizes, then ask an AI coach to explain a decision using the actual solution.")}</p>
<div class="hero-actions">
${withdrawn ? `<a class="home-primary" href="windows/">${withdrawal(t).status}</a>` : `<a class="home-primary" href="${download}">${iconWin} ${t("下载桌面版", "Download desktop")}</a>`}
<a class="home-secondary" href="${repo}"><span aria-hidden="true">★</span> GitHub Star</a>
</div>
<p class="hero-version">${withdrawn ? withdrawal(t).safety : `${r.tag} · ${r.platform} · <a href="windows/">${t("安装校验", "Verify EXE")}</a>`}</p>
<div class="hero-explore"><a href="sandbox/?case=astra">${t("在线体验", "Try fixed study")} ${arrow}</a><a href="#film" data-watch>${play} ${t("观看产品短片", "Watch film")}</a></div>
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
<div><blockquote>${t("“我过牌，他打满池。我的 77 有四成权益，怎么跟了还亏？”","“I checked and he bet pot. Why does calling lose money with 40% equity?”")}</blockquote>
<p>${t("查解、预检和 CPU 求解都可离线完成。可选用内置助手或通过 Skill、CLI、MCP 连接自己的 Agent。先授予只读访问，核对局面和来源后再决定是否授权计算。", "Inspect a study, run preflight and solve on CPU offline. Optionally connect the built-in coach or your own agent through the skill, CLI or MCP. Start with read access. Verify the spot and evidence before granting compute access.")}</p>
<p class="caption">${t("连接在线模型时，问题及所选上下文会发往配置的服务商。AI API 费用由服务商另计。", "Online models receive your question and selected context. AI API fees are billed separately by your provider.")}</p>
${more("ai-poker-analysis/", t("复盘提问示例", "Hand review example"))}　${more("mcp/", t("连接 MCP", "Connect MCP"))}
${withdrawn ? "" : `<details><summary>${t("让 Agent 协助安装", "Install with an agent")}</summary>${agentSetup(t)}</details>`}
</div></section>
${install(t)}
<section class="wrap reading" id="evidence">
<h2>${t("继续研究", "Further reading")}</h2>
<div><p>${t("网页开放翻牌与转牌。要设置自己的范围、计算河牌或调用 AI 教练，请使用桌面版。","Explore the flop and turn online. Set custom ranges, solve the river and ask the AI coach on desktop.")}</p>
<div class="read-links">${more("learn/",t("学习中心","Learn"))}${more("about/",t("产品与边界","Product facts"))}${more("gpu-memory/",t("显存估算","GPU memory"))}${more("quick-start/",t("复现牌局","Study setup"))}${more("windows/",t("安装桌面版","Install desktop"))}${more("study-gpu-benchmark/",t("GPU 首查","First GPU query"))}${more("performance/",t("性能实测","Benchmarks"))}</div></div></section>
</main>
<footer class="bottom"><div class="wrap">${brand(media, "#top")}<div><a href="${repo}/blob/main/LICENSE">AGPL-3.0</a><a href="${repo}/blob/main/docs/site-release.md">${t("分发记录", "Distribution")}</a><a href="known-issues/">${t("已知问题", "Known issues")}</a><a href="${repo}/issues/new?template=bug.yml">${t("反馈问题", "Report issue")}</a><a href="${repo}/issues/new?template=collaboration.yml">${t("合作", "Collaborate")}</a></div></div></footer>
</body></html>
`;
}
