import { writeFileSync, readFileSync } from "node:fs";
import {
  release as r,
  base,
  repo,
  showcase as s,
  features,
  extras,
} from "./content.mjs";
const notes = repo + "/releases/tag/" + r.tag,
  dir = repo + "/releases/download/" + r.tag + "/";
const iconPaths = {
  win: '<path fill="currentColor" stroke="none" d="M2 4l9-1.3v8.6H2zm10-1.5L22 1v10.3H12zM2 12.5h9v8.8L2 20zm10 0h10V23l-10-1.5z"/>',
  play: '<circle cx="12" cy="12" r="10"/><path fill="currentColor" d="M10 8l6 4-6 4z"/>',
  download: '<path d="M12 2v13m-5-5 5 5 5-5M4 15v6h16v-6"/>',
  expand: '<path d="M14 4h6v6m0-6-7 7M4 14v6h6m-6 0 7-7"/>',
  arrow: '<path d="M4 12h16m-7-7 7 7-7 7"/>',
  out: '<path d="M5 19 19 5M6 5h13v13"/>',
  close: '<path d="m5 5 14 14M19 5 5 19"/>',
  menu: '<path d="M2 8h20M2 16h20"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 11v6M12 7v.3"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  minus: '<path d="M5 12h14"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
};
const ico = (id) =>
  `<svg class="icon" width="20" height="20" viewBox="0 0 24 24" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.7" fill="none" aria-hidden="true">${iconPaths[id]}</svg>`;
const fmt = (n) => Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0");
function render(en) {
  const lang = en ? "en" : "zh-Hans",
    root = en ? "../" : "",
    media = root + "media/",
    loc = base + (en ? "en/" : "");
  const t = (cn, us) => (en ? us : cn);
  const title = t(
    "Riverline｜德州扑克单挑翻后研究 · Windows 本地求解",
    "Riverline | Heads-up poker solver for Windows",
  );
  const desc = t(
    "在本地研究德州扑克单挑翻后决策。比较不同下注尺度下的跟注范围，查看每个组合的频率、权益和 EV。",
    "Solve heads-up Hold’em spots on Windows. Compare calling ranges across bet sizes, inspect combo EV and equity, and save your studies locally.",
  );
  const alt = t(
    "河牌工作台，左侧策略矩阵和右侧 A♣Q♣ 的各行动频率与期望值",
    "River strategy grid with action frequencies and EV for A♣ Q♣",
  );
  const note = t(
    "新版工作台预览，界面与公开版有差异",
    "New workbench preview. The public build looks different.",
  );
  const brand = `<a class="brand" href="#top" aria-label="Riverline"><img src="${media}riverline.svg" alt="" width="33" height="33">riverline</a>`;
  const status = `${r.platform} <i>·</i> ${r.label} <i>·</i> ZIP ${t("约 ", "~")}${Math.round(r.bytes / 1e6)} MB${r.signed ? "" : " <i>·</i> " + t("未签名", "Unsigned")}`;
  const board = s.board
    .map(
      (card) =>
        `<span class="${card[1]}">${card[0]}${{ h: "♥", s: "♠", d: "♦", c: "♣" }[card[1]]}</span>`,
    )
    .join("");
  const img = (name, label, more = "") =>
    `<img src="${media}${name}.webp" alt="${label}" loading="lazy" decoding="async" width="1440" height="900" ${more}>`;
  const zoom = (name, label, child = img(name, label)) =>
    `<button class="zoom" type="button" data-zoom="${media}${name}.webp" aria-label="${t("放大查看", "Enlarge")} · ${label}">${child}<span>${ico("expand")}</span></button>`;
  const ext = (url, text) =>
    `<a class="link" href="${url}">${text}${ico("out")}</a>`;
  const first = s.actions[0],
    active = features.filter((f) => f.enabled !== false);
  const links = [
    ["overview", t("产品介绍", "Overview")],
    ["features", t("功能展示", "Features")],
    ["guide", t("使用指南", "Get started")],
  ];
  const rawUrl = dir + r.file,
    guide = repo + "/blob/main/site/";
  const frequently = [
    [
      t(
        "刚开始学 GTO，应该从哪里看起？",
        "Where should I start if I’m new to GTO?",
      ),
      t(
        "先打开入门解库，选一手牌，看看它在过牌和下注之间如何分配。再沿行动线走一步，观察对方的应对。最后再尝试自己设置范围。",
        "Open the starter study and choose a hand. Compare how often it checks and bets, then follow a bet to see the response. Set your own ranges when you’re ready.",
      ),
    ],
    [
      t(
        "频率、权益和 EV 有什么区别？",
        "How do frequency, equity and EV differ?",
      ),
      t(
        "频率表示一个动作在当前策略中出现的比例。权益表示按当前范围发完牌并摊牌时，平均能分到的底池份额。EV 是沿当前策略继续时的期望收益，包含后续下注的影响。",
        "Frequency tells you how often an action is taken. Equity is the expected share of the pot at showdown against the current range. EV accounts for future betting as well.",
      ),
    ],
    [
      t("可以研究六人桌吗？", "Can I study six-max hands?"),
      t(
        "可以按六人桌的翻前位置编辑范围，再选两方进入翻后研究。翻后求解限两人底池，翻前位置配置不提供多人翻后求解。",
        "You can set preflop ranges for six-max positions, then take two players to the flop. Postflop solving is heads-up only.",
      ),
    ],
    [
      t("求解时需要联网吗？", "Do I need an internet connection?"),
      t(
        "下载软件和获取更新时需要网络。标准 CPU 求解和打开已保存的本地研究可以离线完成。分享反馈前，请移除私人牌谱和本机路径。",
        "You need a connection for downloads and updates. CPU solves and saved studies work offline. Remove private hand histories and file paths before posting feedback.",
      ),
    ],
    [
      t(
        "如何保存研究，或者换个下注尺度重算？",
        "How do I reopen a study or change bet sizes?",
      ),
      t(
        "计算完成后选择「保存研究」，下次从「打开研究」找到存档。已有分支可以直接切换。要加入新的下注尺度，先复制为自定义研究，再修改输入并重新求解。",
        "Save the study after solving, then use Open Study to return to it. Follow an existing branch directly. To add a bet size, duplicate the study, edit the tree and solve again.",
      ),
    ],
    [
      t(
        "预检通过后为什么仍可能失败？",
        "Why can a solve fail after preflight?",
      ),
      t(
        "预检会检查输入，实际计算与读取节点还受资源预算限制。保留原研究，复制后减少下注档位或加注层数再试。改变条件后要重新算。",
        "Preflight checks the inputs. Both the solve and subsequent node queries have resource limits. Keep the original, duplicate it, and try a simpler betting tree. Changed inputs require a fresh solve.",
      ),
    ],
    [
      t("怎么反馈问题？", "How can I report a problem?"),
      t(
        "请附上版本号、系统、复现步骤和去除私人信息的截图。",
        "Include your version, operating system, steps to reproduce and a screenshot with personal details removed. ",
      ) +
        ext(
          repo + "/issues/new?template=bug.yml",
          t("报告问题", "Report an issue"),
        ),
    ],
  ];
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${desc}">
<link rel="canonical" href="${loc}">
<link rel="alternate" hreflang="zh-Hans" href="${base}">
<link rel="alternate" hreflang="en" href="${base}en/">
<link rel="alternate" hreflang="x-default" href="${base}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Riverline">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${desc}">
<meta property="og:url" content="${loc}">
<meta property="og:locale" content="${t("zh_CN", "en_US")}">
<meta property="og:locale:alternate" content="${t("en_US", "zh_CN")}">
<meta property="og:image" content="${base}media/share${t("", "-en")}.png">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${alt}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${base}media/share${t("", "-en")}.png">
<noscript><style>.choices,.switches,.chapters,.case-foot button,.zoom span,.analysis-view .link{display:none}.fallback{padding:12px 0;background:var(--sea)}.fallback a{display:inline-block;text-decoration:underline}.zoom,.montage{cursor:auto}.case #settings{color:#152942}</style></noscript>
<meta name="theme-color" content="#faf9f5">
<link rel="icon" href="${media}riverline.svg" type="image/svg+xml">
<link rel="stylesheet" href="${root}site.css">
<script defer src="${root}site.js"></script>
<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "SoftwareApplication", name: "Riverline", url: loc, description: desc, operatingSystem: r.platform, applicationCategory: "EducationalApplication", softwareVersion: r.tag, downloadUrl: rawUrl })}</script>
</head>
<body id="top">
<a href="#overview" class="skip">${t("跳到正文", "Skip to content")}</a>
<header><div class="wrap bar">
${brand}
<nav id="nav" aria-label="${t("主导航", "Main menu")}">${links.map(([id, name]) => `<a href="#${id}">${name}</a>`).join("")}</nav>
<div class="tools"><a class="lang" href="${t("en/index.html", "../index.html")}" hreflang="${t("en", "zh-Hans")}" aria-label="${t("Switch to English", "切换到中文")}">${t("<b>中</b> / EN", "中 / <b>EN</b>")}</a>
<a href="#download" class="head-cta">${t("下载预览版", "Download")}${ico("download")}</a>
<button id="menu" type="button" aria-label="${t("菜单", "Menu")}" aria-controls="nav" aria-expanded="false">${ico("menu")}${ico("close")}</button></div>
</div></header>
<main>
<section class="wrap hero" id="overview">
<div class="intro">
<div class="board">${board}<small>${t("底池", "Pot")} ${s.pot} bb</small></div>
<h1>${t("这张河牌，<br>该下多大？", "How much would you bet on this river?")}</h1>
<p>${t("Riverline 是本地德州扑克单挑翻后求解器。<br>换个下注尺度，看看对手用哪些牌跟注。", "Solve heads-up Hold’em spots on your PC with Riverline. Change the bet size and see which hands still call.")}</p>
<div class="actions"><a href="#download" class="primary">${ico("win")}${t("下载 Windows 预览版", "Get it for Windows")}</a>
<a class="watch" href="#demo" data-time="0">${ico("play")}${t("查看演示", "Watch demo")}</a></div>
<div class="meta">${status}</div>
</div>
<figure class="composition">
<button class="montage" type="button" data-zoom="${media}${s.full}.webp" aria-label="${t("查看完整工作台", "View the full workbench")}">
<span class="grid-crop"><img src="${media}${s.hero}.webp" width="1720" height="1400" fetchpriority="high" alt="${t("河牌策略矩阵", "River strategy grid")}"></span>
<img class="float" src="${media}${s.combo}.webp" width="1042" height="640" fetchpriority="high" alt="${alt}">
</button><figcaption>${note}</figcaption></figure>
</section>
<section class="case" id="case"><div class="wrap">
<div class="case-head"><div><h2>${t("下注变大，哪些牌还会跟？", "Which hands call a bigger bet?")}</h2>
<p>${t("切换下注尺度，看后行动方（IP）整个范围的跟注频率如何变化。", "Switch bet sizes to compare how often the player in position calls across their entire range.")}</p></div>
<div class="readout" aria-live="polite" aria-atomic="true"><div>${t("跟注", "Call")}<strong id="call">${first.call}%</strong></div><div>${t("弃牌", "Fold")}<strong id="fold">${first.fold}%</strong></div></div></div>
<div class="case-tools"><div class="choices" role="group" aria-label="${t("先行动方下注", "Out-of-position bet")}">${s.actions.map((a, i) => `<button data-img="${media}${a.shot}.webp" data-call="${a.call}" data-fold="${a.fold}" type="button" aria-pressed="${!i}">${a.stake} bb <small>${a.percent}%</small></button>`).join("")}</div>
<a class="link" href="#settings" id="spec-trigger">${ico("info")}${t("复现设置", "Study inputs")}</a></div>
<noscript><div class="fallback">${s.actions.map((a) => `<a href="${media}${a.shot}.webp">${a.stake} bb · ${t("跟注", "Call")} ${a.call}%</a>`).join("　")}</div></noscript>
<figure class="full">${zoom(first.shot, t("后行动方应对", "In-position strategy"), img(first.shot, t("IP 跟注与弃牌矩阵", "IP calling and folding ranges"), 'id="response"'))}</figure>
<div class="case-foot"><span>${t("绿色为跟注，蓝色为弃牌。频率仅适用于本例的范围和行动树。", "Green shows calls and blue shows folds. Frequencies apply to this example’s ranges and betting tree.")}</span><button data-zoom="${media}${s.full}.webp">${t("查看下注方策略", "See the bettor’s strategy")} ${ico("expand")}</button></div>
<details id="settings"><summary>${t("研究参数与双方范围", "Study parameters and ranges")}${ico("plus")}</summary>
<p>${t("原创教学局面，由本地 CPU 求解。河牌 Q♥ 8♥ 5♣ 2♠ J♦，根底池 10 bb，有效后手 30 bb，无抽水。OOP 可过牌或下注 33%、75%、125% 底池。过牌后 IP 可过牌或下注 75%，面对下注只可跟注或弃牌。", "An original CPU-solved example. River Q♥ 8♥ 5♣ 2♠ J♦, 10 bb pot, 30 bb effective, no rake. OOP can check or bet 33%, 75% or 125% pot. After a check, IP can check or bet 75% pot. Facing a bet, either player can only call or fold.")}</p>
<div class="resources"><a href="${media}OOP.txt" download>OOP · 377 ${ico("download")}</a><a href="${media}IP.txt" download>IP · 264 ${ico("download")}</a><a href="${media}case.json" download>${t("完整参数", "Parameters")} JSON ${ico("download")}</a></div></details>
</div></section>
<section class="film wrap section" id="demo"><div><h2>${t("跟着算一手河牌", "From board to solution")}</h2>
<p>${t("从双方范围和下注尺度开始，看看如何求解、比较打法，再保存这次研究。", "Start with two ranges and a betting tree. Solve the spot, then revisit the original decision.")}</p>
<div class="chapters">${s.chapters.map(([sec, cn, us]) => `<button data-time="${sec}"><span>${fmt(sec)}</span>${t(cn, us)}${ico("play")}</button>`).join("")}</div></div>
<figure><div class="player"><video controls playsinline preload="none" width="1920" height="1080" poster="${media}${s.poster}.webp" aria-label="${t("河牌研究演示", "River study walkthrough")}">
<source src="${media}${s.movie}.mp4" type="video/mp4">
<track kind="captions" label="简体中文" src="${media}${s.movie}.zh.vtt" srclang="zh-Hans"${t(" default", "")}>
<track kind="captions" label="English" src="${media}${s.movie}.en.vtt" srclang="en"${t("", " default")}>
</video><button class="cover" data-time="0" aria-label="${t("播放视频", "Play video")}"><span></span></button></div>
<figcaption>${fmt(s.duration)} · ${t("新版界面演示 · 中英字幕，无旁白", "Workbench preview · EN / 中文 captions · No audio")} <a class="link" href="${media}${s.movie}.mp4" download>MP4 ${ico("download")}</a></figcaption></figure></section>
<section class="analysis section" id="features"><div class="wrap">
<h2>${t("从一手牌，看清双方范围", "One hand. Two ranges.")}</h2>
<div class="switches" role="group" aria-label="${t("选择分析视图", "Analysis views")}">${active.map((f, j) => `<button aria-pressed="${!j}" aria-controls="view-${f.shot}">${t(...f.label)}</button>`).join("")}</div>
${active.map((f) => `<div id="view-${f.shot}" class="analysis-view"><figure>${zoom(f.shot, t(...f.label))}</figure><div><h3>${t(...f.title)}</h3><p>${t(...f.text)}</p><button class="link" data-zoom="${media}${f.shot}.webp">${t("放大查看", "View full size")}${ico("expand")}</button></div></div>`).join("")}
</div></section>
<section class="wrap section extras">
<h2>${t("从翻前范围或练习牌局开始", "Two ways into a study")}</h2>
<div class="pair">${extras
    .filter((f) => f.enabled)
    .map(
      (f) =>
        `<article>${zoom(f.shot, t(...f.title))}<h3>${t(...f.title)}</h3><p>${t(...f.text)}</p><small>${f.status === "local" ? t("开发环境演示 · 需要额外的练习规则环境，公开版暂不保证可用", "Development build · Requires a separate rules environment. Availability in the public build is unconfirmed.") : f.status === "preview" ? note : r.label}</small></article>`,
    )
    .join("")}</div>
</section>
<section class="download" id="download"><div class="wrap section"><div class="get"><h2>${t("下载 Riverline", "Download Riverline")}</h2>
<p>${r.label}　/　${r.date}</p><a class="primary" href="${rawUrl}">${ico("win")}${t("下载 Windows 预览版", "Download Windows ZIP")} ${ico("download")}</a>
<div class="meta">${status}</div>
<div class="links">${ext(dir + "SHA256.txt", "SHA256.txt")}${ext(notes, t("发布说明", "Release notes"))}</div></div>
<div class="system"><h3>${t("用本地 CPU 求解", "Local solves on your CPU")}</h3><p>${t("标准 CPU 求解无需独立显卡或另装 Python。可从翻牌、转牌或河牌开始两人研究。所需内存随范围和行动树变化，请先预检。", "The CPU solver needs neither a dedicated GPU nor a separate Python installation. Start heads-up on the flop, turn or river. Memory use depends on the ranges and tree, so run preflight first.")}</p>
<details><summary>${t("GPU Beta 需要什么配置？", "What does GPU Beta require?")}${ico("plus")}</summary>
<p>${t("可选的 GPU 试算仅支持两人、无抽水、等有效筹码的翻牌起点。需要支持 CUDA 和 NVML 的 NVIDIA 驱动，以及在 Windows 注册、由 Python Software Foundation 签名的 64 位 CPython 3.11–3.14。", "GPU Beta is optional and supports heads-up, no-rake, equal-effective-stack flop starts. You need an NVIDIA driver with CUDA and NVML, plus registered, 64-bit CPython 3.11–3.14 signed by the Python Software Foundation.")}</p>
<p>${t("显存预检失败即停止，不会自动切换到 CPU。默认 FP32。主要用于策略和范围浏览，不提供完整的 EV 和权益报告。", "If the VRAM check fails, the job stops without switching to CPU. The default is FP32. Use it to explore strategies and ranges, without the full EV and equity reports.")}</p></details>
<details><summary>${t("官网演示和下载版有什么区别？", "How does the demo differ from this download?")}${ico("plus")}</summary><p>${t("页面演示使用新版工作台", "The demo uses workbench build")} ${s.source}${t("。公开预览版", "; the public download is")} ${r.label} (${r.source}) ${t("包含翻前范围编辑和 GPU Beta。界面、菜单与报告请以下载版为准。", "which includes preflop range editing and GPU Beta. The interface, menus and available reports may differ.")}</p></details>
<details><summary>${t("历史版本与更新记录", "Older versions and changelog")}${ico("plus")}</summary><div class="links">${ext(repo + "/releases", t("更新记录", "All releases"))}${[3, 2].map((n) => ext("https://github.com/tyRant-yun/riverline-releases/releases/tag/v0.1.0-preview." + n, "Preview " + n + " · CPU")).join("")}</div></details>
</div></div></section>
<section class="wrap section guide" id="guide">
<div><h2>${t("第一次打开", "Your first study")}</h2><p>${t("从随附的入门解库开始，无需等待求解。", "Open the bundled starter study without waiting for a solve.")}</p>${ext(guide + "quick-start.md" + t("", "#english-quick-start"), t("动手算一个小例子", "Try a small river solve"))}</div>
<ol><li><h3>${t("校验文件，完整解压", "Verify and extract the ZIP")}</h3><p>${t("比对 ZIP 的 SHA-256 和发布页的校验值，完整解压到新目录，再核对包内的 EXE.sha256。校验不一致请勿运行。", "Compare the ZIP’s SHA-256 with the release checksum. Extract everything to a new folder and check EXE.sha256. Stop if either hash differs.")}</p>
<details><summary>${t("查看校验值和 PowerShell 命令", "Show checksum and PowerShell commands")}${ico("plus")}</summary><code>${r.sha256}</code><code>Get-FileHash .\\${r.file} -Algorithm SHA256</code><code>Get-FileHash .\\Riverline-Win64-ReleaseCandidate.exe -Algorithm SHA256</code></details></li>
<li><h3>${t("启动 Windows 预览版", "Launch the preview")}</h3><p>${t("核对后运行", "After verification, launch")} <b>Riverline-Win64-ReleaseCandidate.exe</b>${t("。首次启动可能需要准备 WebView2。此版本未签名，若遇到未知发布者提示，请重新核对来源与哈希，保留系统安全防护。", ". First launch may prepare WebView2. This build is unsigned. If Windows warns about an unknown publisher, recheck the source and hashes. Keep security protections on.")}</p>${ext(guide + "windows-installation.md" + t("", "#english-setup"), t("安装与排错", "Installation help"))}</li>
<li><h3>${t("沿着行动线，看一手牌", "Follow a line")}</h3><p>${t("进入研究，打开入门解库。选中矩阵里有颜色的手牌，再点一个下注动作，查看另一方会怎么应对。要保留自己的计算结果，完成后记得保存研究。", "In Study, open the starter library (打开入门解库). Choose a colored hand in the grid, then select a bet to see the response. Save your own studies after solving.")}</p></li></ol></section>
<section class="faq wrap section" id="faq"><h2>${t("常见问题", "FAQ")}</h2><div>${frequently.map(([a, b]) => `<details><summary>${a}${ico("plus")}</summary><p>${b}</p></details>`).join("")}</div></section>
</main>
<footer><div class="wrap"><div>${brand}<p>${t("仅供离桌研究与练习，不用于实时辅助。", "For off-table study and practice only. No real-time assistance.")}</p></div><div class="links"><a href="#faq">FAQ</a><a href="${repo}">GitHub</a><a href="${repo}/issues/new?template=bug.yml">${t("报告问题", "Report issue")}</a><a href="${repo}/issues/new?template=collaboration.yml">${t("参与协作", "Contribute")}</a></div></div></footer>
<dialog aria-label="${t("工作台大图", "Workbench image")}" id="viewer"><div class="viewer-bar"><span>${t("新版工作台", "Workbench preview")}</span><button id="scale" aria-label="${t("切换原始大小", "Toggle actual size")}">${ico("plus")}${ico("minus")}</button><button id="close" aria-label="${t("关闭", "Close")}">${ico("close")}</button></div><div class="viewport" tabindex="0"><img alt=""></div></dialog>
</body></html>
`;
}
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${["", "en/"]
  .map(
    (suffix) => `  <url><loc>${base}${suffix}</loc>
    <xhtml:link rel="alternate" hreflang="zh-Hans" href="${base}"/>
    <xhtml:link rel="alternate" hreflang="en" href="${base}en/"/>
    <xhtml:link rel="alternate" hreflang="x-default" href="${base}"/>
  </url>`,
  )
  .join("\n")}
</urlset>
`;
for (const [path, content] of Object.entries({
  "index.html": render(false),
  "en/index.html": render(true),
  "sitemap.xml": sitemap,
  "robots.txt": `User-agent: *\nAllow: /\nSitemap: ${base}sitemap.xml\n`,
})) {
  const file = "site/" + path;
  if (process.argv.includes("--check")) {
    if (readFileSync(file, "utf8").replaceAll("\r\n", "\n") !== content)
      throw Error("Regenerate " + file);
  } else writeFileSync(file, content);
}
