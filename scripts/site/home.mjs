import { readFileSync } from "node:fs";
import { brandAsset, shareAsset } from "./brand.mjs";
import { release as r, agentSetup, agentGuide, base, repo, showcase } from "./content.mjs";
import { withdrawn, withdrawal } from "./withdrawal.mjs";

const capture = JSON.parse(readFileSync(new URL("../../site/media/workbench-evidence.json", import.meta.url), "utf8"));
const notes = repo + "/releases/tag/" + r.tag;
const dir = repo + "/releases/download/" + r.tag + "/";
const download = dir + r.file;
const docs = repo + "/blob/main/";
const pct = n => (n*100).toFixed(1) + "%";
const bb = n => n.toFixed(3);
const arrow = '<span aria-hidden="true">→</span>';
const arrowOut = '<span aria-hidden="true">↗</span>';
const iconWin = '<svg width="19" height="19" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M2 4l9-1.3v8.6H2zm10-1.5L22 1v10.3H12zM2 12.5h9v8.8L2 20zm10 0h10V23l-10-1.5z"/></svg>';
const card = c => '<span class="'+c[1]+'">'+c[0]+({h:"♥",s:"♠",d:"♦",c:"♣"})[c[1]]+'</span>';
const link = (url, text, mark=arrow) => '<a class="home-link" href="'+url+'">'+text+' '+mark+'</a>';

export function renderHome(en) {
 const root=en?"../":"", media=root+"media/", loc=base+(en?"en/":""), lang=en?"en":"zh-Hans";
 const t=(zh,english)=>en?english:zh;
 const title=t("AskSolver｜免费开源德州扑克 GTO 求解器与 AI 研究工作台","AskSolver | Free open-source Texas Hold’em GTO solver and AI research workbench");
 const desc=t("免费开源的本地德州扑克翻后 GTO 求解器。自定义范围与行动树，查看策略、权益、EV 和公共牌报告；结合 AI、CLI/MCP 与河牌 Node Lock 进行研究。","Free, open-source Texas Hold’em postflop GTO solver and AI research workbench. Build ranges and betting trees, explore strategy, equity and EV, compare river node locks, and connect your agent through CLI or MCP.");
 const alt=t("AskSolver 当前源码工作台：真实河牌归档、策略矩阵、具体组合和右侧证据回放。","AskSolver current-source workbench: real archived river study, strategy matrix, exact combo and evidence replay.");
 const brand='<a class="brand" href="#top" aria-label="AskSolver"><img src="'+media+brandAsset+'" alt="" width="40" height="40">AskSolver</a>';
 const nav=[["overview",t("产品","Product")],["features",t("能力","Capabilities")],["case",t("实验","Experiment")],["guide",t("接入 AI","Connect AI")]];
 const status=r.platform+" · "+r.label+" · "+(r.signed?t("已签名","Signed"):t("未签名","Unsigned"));
 const notice=withdrawal(t);
 const scene=capture.board.map(card).join("");
 const combo=capture.combo.match(/../g).map(card).join("");
 return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><meta name="description" content="${desc}">
<meta name="robots" content="max-image-preview:large">
<link rel="canonical" href="${loc}">
<link rel="alternate" hreflang="zh-Hans" href="${base}">
<link rel="alternate" hreflang="en" href="${base}en/">
<link rel="alternate" hreflang="x-default" href="${base}">
<meta property="og:type" content="website"><meta property="og:site_name" content="AskSolver">
<meta property="og:title" content="${title}"><meta property="og:description" content="${desc}"><meta property="og:url" content="${loc}">
<meta property="og:locale" content="${t("zh_CN","en_US")}"><meta property="og:locale:alternate" content="${t("en_US","zh_CN")}">
<meta property="og:image" content="${base}media/${shareAsset(en)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="${alt}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${title}"><meta name="twitter:description" content="${desc}"><meta name="twitter:image" content="${base}media/${shareAsset(en)}"><meta name="twitter:image:alt" content="${alt}">
<link rel="help" type="text/plain" href="${root}llms.txt" title="AskSolver documentation"><meta name="theme-color" content="#fbf9f2">
<link rel="icon" href="${media}${brandAsset}" type="image/svg+xml">
<link rel="stylesheet" href="${root}site.css"><link rel="stylesheet" href="${root}home.css">
<script defer src="${root}site.js"></script>${withdrawn ? "" : `<script defer src="${root}install.js"></script>`}
<script type="application/ld+json">${JSON.stringify({"@context":"https://schema.org","@type":"SoftwareApplication",name:"AskSolver",url:loc,description:desc,operatingSystem:r.platform,applicationCategory:"EducationalApplication",sameAs:repo,image:base+"media/"+shareAsset(en),applicationSubCategory:"Postflop poker solver",isAccessibleForFree:true,...(withdrawn ? {} : {softwareVersion:r.tag,downloadUrl:download,fileSize:r.bytes+" bytes",releaseNotes:notes,offers:{"@type":"Offer",price:0,priceCurrency:"USD",url:download}})})}</script>
</head>
<body id="top" class="home">
<a class="skip" href="#overview">${t("跳至主要内容","Skip to content")}</a>
<header><div class="wrap bar">${brand}
<nav id="nav" aria-label="${t("主菜单","Main menu")}">${nav.map(([id,label])=>'<a href="#'+id+'">'+label+'</a>').join("")}<a class="nav-github" href="${repo}">GitHub ${arrowOut}</a></nav>
<div class="tools"><a class="lang" href="${t("en/","../")}" hreflang="${t("en","zh-Hans")}" aria-label="${t("Switch to English","切换至中文")}">${t("<b>中</b> / EN","中 / <b>EN</b>")}</a>
<a class="head-cta" href="#download">${withdrawn ? t("撤回说明","Status") : t("下载","Download")} ↓</a><button id="menu" type="button" aria-label="${t("菜单","Menu")}" aria-controls="nav" aria-expanded="false"><svg width="20" height="20" viewBox="0 0 20 20" stroke="currentColor" stroke-width="1.5"><path d="M2 6h16M2 14h16"/></svg><svg width="20" height="20" viewBox="0 0 20 20" stroke="currentColor" stroke-width="1.5"><path d="m4 4 12 12M16 4 4 16"/></svg></button></div>
</div></header>
<main>
<section class="wrap home-hero" id="overview">
<div class="hero-copy"><div class="eyebrow"><span class="status-dot"></span>${t("免费 · 开源 · 本地运行","FREE · OPEN SOURCE · LOCAL")}</div>
<h1>${t("德州扑克 GTO 求解器<br><em>与 AI 研究工作台</em>","Poker GTO solver.<br><em>AI research workbench.</em>")}</h1>
<p class="hero-intro">${t("自定义范围与行动树，用本地 Solver 计算真实策略。结合 AI 读取解、比较方案、规划实验；用可定位的 Solver 证据核对判断。","Define the ranges and betting tree, solve locally, then ask AI to read the evidence, compare strategies and plan controlled experiments.")}</p>
<div class="hero-actions">${withdrawn ? `<a class="home-primary" href="windows/">${notice.status} ${arrow}</a>` : `<a class="home-primary" href="${download}">${iconWin}${t("下载 Windows 版","Download for Windows")}</a>`}<a class="home-secondary" href="${repo}"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="m12 2.5 2.9 5.9 6.5.9-4.7 4.6 1.1 6.5-5.8-3.1-5.8 3.1 1.1-6.5-4.7-4.6 6.5-.9z"/></svg>${t("在 GitHub 上 Star","Star on GitHub")}</a></div>
<div class="hero-quick">${link("quick-start/",t("第一次求解","Quick start"))}</div>
${withdrawn ? `<p class="release-line">${t("请停止下载和安装。请保留 PolicyV1 工作区，勿用旧版覆盖。","Do not download or install. Keep PolicyV1 intact and do not overwrite it with an older version.")}</p>` : `<p class="release-line">${status} · ${(r.bytes/1e6).toFixed(2)} MB · ${t("应用免费下载；AI API 费用由服务商另计。","Free application download; AI API fees are billed separately by the provider.")}</p>`}
<p class="hero-caption">Ask. Solve. Understand.</p>
</div>
<figure class="workbench-preview"><div class="workbench-frame"><button type="button" data-zoom="${media}workbench.webp" aria-label="${t("放大真实工作台截图","Enlarge real workbench screenshot")}"><img src="${media}workbench.webp" width="1600" height="1000" fetchpriority="high" alt="${alt}"></button><span class="frame-note">${t("当前源码预览 · 真实归档回放","Current-source preview · real archive replay")}</span></div>
<figcaption>${t("截图不是模拟页面，也不是实时模型回复。","Actual application capture, not a mock-up or a live model response.")} ${link(media+"workbench-evidence.json",t("核对读数","Verify data"),arrowOut)}</figcaption></figure>
</section>
<section class="work-flow"><div class="wrap"><div class="flow-title"><div class="eyebrow">${t("一条研究主线","ONE RESEARCH LOOP")}</div><h2>${t("从问题到可复查的结论。","From question to verifiable result.")}</h2></div>
<ol class="flow-grid">
<li><span class="step-n">01 / ASK</span><h3>${t("提出研究问题","Ask a question")}</h3><p>${t("指定牌面、位置和范围，询问一手牌的策略或提出一个对手偏差假设。","Specify the board, positions and ranges. Ask about a strategy or propose an opponent deviation.")}</p></li>
<li><span class="step-n">02 / SOLVE</span><h3>${t("计算或读取证据","Solve or read evidence")}</h3><p>${t("读取已有解，或确认树、预算和约束后本地求解。不替用户偷偷修改条件。","Read a saved solution or confirm the tree, budget and constraints before solving locally.")}</p></li>
<li><span class="step-n">03 / UNDERSTAND</span><h3>${t("对照 · 验证 · 复现","Compare, verify, repeat")}</h3><p>${t("在同一节点对比频率、权益和 EV；保留原解及派生解，记录条件与精度限制。","Compare frequencies, equity and EV at the same node. Retain the original and derived studies with their assumptions and limits.")}</p></li>
</ol></div></section>

<section class="wrap home-section evidence-feature" id="evidence">
<div class="evidence-copy"><div class="eyebrow">${t("让数据回答，而不是让 AI 猜","EVIDENCE, NOT GUESSWORK")}</div>
<h2>${t("同一节点，不同手牌。","Same node. Different hand.")}</h2>
<p>${t("在真实归档里，切换范围和实体组合，就能看见它们的行动频率差异。Agent 查询的是相同的本地 Solver 数据。","Switch between the entire range and an exact combo in a real study. The agent reads the same local solver data.")}</p>
<div class="board evidence-board"><div class="evidence-cards">${scene}</div><small>${t("底池","Pot")} ${capture.potBb} bb</small><div class="evidence-cards"><span class="hand-divider">/</span>${combo}</div></div>
<div class="metric-row">
<div><span>${t("本手过牌","Combo checks")}</span><strong>${pct(capture.comboStrategy[0])}</strong></div>
<div><span>${t("全范围过牌","Range checks")}</span><strong>${pct(capture.rangeFrequencies[0])}</strong></div>
<div><span>${t("过牌 − 下注 EV","Check − bet EV")}</span><strong>${bb(capture.actionEv[0]-capture.actionEv[1])}<small> bb</small></strong></div>
</div>
<p class="evidence-note">${t("教学用河牌锁定派生档；行动 EV 差对应这份解的后续策略，不是重新优化后的均衡收益。","Educational river node-lock derivative. Action EV differences use the recorded continuation policy; they are not a newly optimized equilibrium.")}</p>
${link("study-first-query/",t("怎样读懂这份河牌解？","How to read this river solve"))} ${link(media+"workbench-evidence.json",t("查看本机回执 JSON","Read local receipt JSON"),arrowOut)}
</div>
<figure class="evidence-figure"><button type="button" data-zoom="${media}evidence-panel.webp" aria-label="${t("放大策略证据","Enlarge strategy evidence")}"><img src="${media}evidence-panel.webp" width="406" height="349" loading="lazy" alt="${t("真实证据卡：本手与全范围的行动频率及 EV 对照。","Actual evidence panel comparing combo and range action frequencies and EV.")}"></button><figcaption>${t("本机 Solver 回执 · 当前源码界面","Local solver receipt · current-source rendering")}</figcaption></figure>
</section>

<section class="capabilities home-section" id="features"><div class="wrap">
<div class="section-head"><div class="eyebrow">${t("研究能力","CAPABILITIES")}</div><h2>${t("不局限于一张策略表。","More than a strategy chart.")}</h2><p>${t("从自定义输入开始，深入研究每条行动线。","Define your own inputs and examine each line in depth.")}</p></div>
<div class="cap-grid">
<article><span class="cap-index">01</span><h3>${t("范围与行动树","Ranges and betting trees")}</h3><p>${t("拖绘组合、调整权重；输入底池、有效后手、下注和加注尺度。六人桌可按两个翻后参与位置建模。","Paint weighted ranges, set the pot and effective stacks, and define bet and raise sizes. Model two participating positions from a six-max table.")}</p>${link(docs+"docs/user/README.md",t("范围和建树指引","Range and tree guide"),arrowOut)}</article>
<article><span class="cap-index">02</span><h3>${t("逐手、逐街的策略解释","Strategy at every saved street")}</h3><p>${t("矩阵、实体组合、策略分组、权益与 EV、行动线、阻挡效应和公共牌报告。具体视图取决于存档覆盖。","Strategy matrix, exact combos, hand groups, equity, EV, action history, blockers and board reports, where supported by the archive.")}</p>${link("study-bb77/",t("大注低频，是否更亏？","Does a rare bet lose more EV?"))}</article>
<article><span class="cap-index">03</span><h3>${t("本地 CPU / GPU 求解","Local CPU / GPU solving")}</h3><p>${t("CPU 支持翻、转、河牌起算并保存研究；GPU Beta 面向受支持的翻牌局面。预检资源、到达范围与存档精度，不隐式改变输入。","CPU studies can start on the flop, turn or river; GPU Beta targets supported flop trees. Check resource, range and archive constraints without silently changing inputs.")}</p>${link("performance/",t("性能与存储实测","Performance and storage"))} ${link("study-gpu-benchmark/",t("如何读 GPU 首查时间？","How to read GPU time to first query"))}</article>
<article><span class="cap-index">04</span><h3>${t("Node Lock 反事实实验","Node Lock counterfactuals")}</h3><p>${t("锁定可重建河牌节点的行动频率，改动对手偏差后计算派生解，再与原解比较。保留原文件及约束记录。","On supported river nodes, change an action frequency, calculate a derived study and compare it with the original. Preserve the study and experiment constraints.")}</p>${link("#case",t("看一个锁定实验","See a lock experiment"))} ${link("study-river-lock/",t("为何多弃牌不到十个百分点？","Why fewer than ten points?"))}</article>
</div></div></section>

<section class="wrap home-section experiment" id="case"><div class="section-head"><div class="eyebrow">${t("一项可核验的受控实验","A CONTROLLED EXPERIMENT")}</div><h2>${t("如果对手面对下注，多弃牌 10 个百分点？","What if the opponent folds ten percentage points more?")}</h2><p>${t("独立教学案例：河牌 J♠ 7♦ 2♣ 9♥ 4♠，底池 20 bb，有效后手 80 bb。锁定 IP 面对 75% 底池下注的弃牌率，重算 OOP 首注策略。","Separate educational study: river J♠ 7♦ 2♣ 9♥ 4♠, pot 20 bb, effective stack 80 bb. Lock IP’s fold frequency facing a 75%-pot bet and re-solve OOP’s opening policy.")}</p></div>
<div class="experiment-grid"><div class="experiment-chart"><div class="chart-head">${t("OOP 首注频率","OOP opening bet frequency")}<span>${t("原解 / 派生解","Original / Derivative")}</span></div>
<div class="comparison-line"><span>${t("原解","Original")}</span><div><i style="width:22.482%"></i></div><b>22.482%</b></div>
<div class="comparison-line emphasized"><span>${t("派生解","Derivative")}</span><div><i style="width:52.012%"></i></div><b>52.012%</b></div>
<div class="experiment-ev"><small>${t("OOP 起点范围 EV","OOP root range EV")}</small><div>9.1804 <span>→</span> 9.6363 <small>bb</small></div><strong>+0.4559 bb</strong></div></div>
<div class="experiment-copy"><h3>${t("用真实到达范围解释差异。","Account for the new reaching range.")}</h3><p>${t("原解 IP 弃牌 45.433%，按原到达权重锁至 55.433%。重算后按新联合到达权重，实际为 53.529%。锁定目标达到，不代表新权重下也恰好多 10 个百分点。","IP folds 45.433% in the original and is locked to 55.433% under its original reach weights. With the new joint reach weights after re-solving, the observed frequency is 53.529%.")}</p>${link(docs+"docs/examples/river-lock.md",t("查看完整输入、精度与复现","Full experiment and limitations"),arrowOut)}<small>${t("历史研究实测，非实时生成；与上方工作台是两个不同的解。","Published historical result, not a live calculation; distinct from the workbench study above.")}</small></div></div>
<details class="more-case"><summary>${t("另一个可复现的下注尺度实验","Another reproducible bet-sizing study")} <span>+</span></summary><p>${t("Q♥ 8♥ 5♣ 2♠ J♦，底池 10 bb，有效后手 30 bb。固定范围，比较 IP 面对三个已建下注尺度的跟注与弃牌频率。","Q♥ 8♥ 5♣ 2♠ J♦, pot 10 bb, effective stack 30 bb. Fixed input ranges, compare IP’s call/fold frequencies at three existing sizes.")}</p>
<div class="sizing-results">${showcase.actions.map(a=>'<div><b>'+a.percent+'% · '+a.stake+' bb</b><div class="sizing-bar"><span style="width:'+a.call+'%">'+t("跟注","Call")+' '+a.call+'%</span><span style="width:'+a.fold+'%">'+t("弃牌","Fold")+' '+a.fold+'%</span></div></div>').join("")}</div>
<div class="links"><a href="${media}OOP.txt" download>OOP 377 ↓</a><a href="${media}IP.txt" download>IP 264 ↓</a><a href="${media}case.json" download>${t("完整输入 JSON","Full input JSON")} ↓</a></div><small>${t("历史教学案例，所有概率为 IP 整体范围。","Historical educational example; all probabilities refer to IP’s overall range.")}</small></details>
</section>

<section class="ai-section home-section" id="guide"><div class="wrap"><div class="section-head"><div class="eyebrow">${t("两种 AI 接入方式","TWO WAYS TO CONNECT AI")}</div><h2>${t("与自己的 AI 一起研究。","Research with your own AI.")}</h2><p>${t("同一研究服务，同一本地解库。模型解释和计算结果不是一回事。","One research service, one local study library. Model explanations and solver results are not the same thing.")}</p></div>
<div class="ai-grid"><article><div class="ai-kicker">01 / ${t("内置助手","IN-APP ASSISTANT")}</div><h3>${t("配置自己的模型 API","Bring your model API")}</h3><p>${t("在研究工作台打开 AI 研究助手，配置 OpenAI、DeepSeek 或兼容接口；按当前牌面、行动线和组合提问。可用临时会话。","Open the research assistant and configure OpenAI, DeepSeek or a compatible endpoint. Ask about the current board, line and combo; temporary chats are supported.")}</p><div class="ai-example">${t("“比较这手牌的行动频率与 EV。”","“Compare the frequencies and EV of this hand.”")}</div></article>
<article><div class="ai-kicker">02 / ${t("外部 Agent","EXTERNAL AGENT")}</div><h3>Codex · Claude Code · ${t("其他 Agent","Other agents")}</h3><p>${t("通过研究 Skill、CLI 或 MCP 查解、创建计划和查询作业；用户授予只读或计算权限，主动共享当前视图。","Use the research skill, CLI or MCP to read studies, plan and query jobs. Grant read or compute access and explicitly share the current view.")}</p><div class="ai-links">${withdrawn ? "" : link(agentGuide,t("安装 Skill","Install the skill"),arrowOut)}${link(docs+"docs/research-agent.md","CLI / MCP",arrowOut)}</div></article></div>
<div class="trust-strip"><strong>${t("Solver 负责数字；Agent 负责研究流程。","Solver computes; the agent researches.")}</strong><p>${t("本地手动求解、查看存档不需要模型密钥。AI API 费用由服务商另计。内置模型可能把研究数据发送至你指定的服务商；求解或锁定提交必须明确授权，未建动作没有精确 EV；AI 的解读仍可能有误，应以实际解与证据为准。","Manual local solving and saved-study browsing require no model key. AI API fees are billed separately. Your chosen model provider may receive study data. Solves and locks require authorization; an unmodeled action has no exact action EV. Model explanations can be wrong; verify them against the actual study.")}</p></div>
</div></section>

<section class="wrap home-section release-area" id="download">
${withdrawn ? `<div class="section-head"><div class="eyebrow">${t("Windows 版暂停分发","WINDOWS DOWNLOADS PAUSED")}</div>
<h2>${notice.status}</h2><p>${notice.stop}</p></div>
<div class="release-grid">
<div class="download-panel"><h3>${t("GPU 求解可能失败","GPU solves can fail")}</h3>
<p>${notice.problem}</p>${link("known-issues/",t("已知问题与恢复指引","Known issues and recovery"))}</div>
<div class="download-panel source-panel"><h3>${t("已经安装？","Already installed?")}</h3>
<p>${notice.safety}</p>${link("windows/",t("如何保留工作区","Keeping your workspace"))}</div>
</div>` : `<div class="section-head"><div class="eyebrow">${t("开始使用","GET STARTED")}</div><h2>${t("下载 AskSolver。","Download AskSolver.")}</h2><p>${t("Windows 11 x64，无需独立显卡或另装 CPython；本地研究无需模型 API。","Windows 11 x64. No discrete GPU or separate CPython installation required. Local research needs no model API.")}</p></div>
<div class="release-grid"><div class="download-panel"><span class="release-badge">${t("正式发行","Stable release")} · ${r.label}</span><h3>${t("Windows 桌面版","Windows desktop")}</h3><p>${r.date} · ${t("未签名 Windows 发布者","Unsigned Windows publisher")}</p><a class="home-primary" href="${download}">${iconWin}${r.offline ? t("标准 EXE","Standard EXE") : t("下载 EXE","Download EXE")} · ${(r.bytes/1e6).toFixed(2)} MB ↓</a><p class="small">${r.offline ? t("标准版使用已安装的 WebView2。","Standard uses the installed WebView2 Runtime.") : t("自带 CEF 桌面窗口，无需另装浏览器。","Includes the CEF desktop runtime. No browser installation required.")}</p>
${r.manualInstall ? `<p class="small">${r.offline ? t("请手动下载 EXE。v0.3.9 启用独立工作区，不向旧版本提供增量更新。","Please download the EXE manually. This release uses a separate workspace. Earlier versions cannot receive v0.3.9 through delta updates.") : t("从旧版升级请手动下载 EXE。新版工作区独立，不提供跨通道增量更新。","To switch from the old channel, download the EXE manually. The new workspace is separate and cross-channel delta updates are unavailable.")}</p>` : ""}
<div class="links">${r.offline ? `<a href="${dir+r.offline.file}">${t("完整离线版","Offline EXE")} · ${(r.offline.bytes/1e6).toFixed(2)} MB ↓</a>` : ""}<a href="${notes}">${t("发行说明","Release notes")} ↗</a><a href="${dir+"SHA256.txt"}">SHA256.txt ↗</a></div>
<details><summary>${t("校验下载文件","Verify file hashes")} +</summary><code>Get-FileHash .\\${r.file} -Algorithm SHA256</code><code>${r.sha256}</code>${r.offline ? `<code>Get-FileHash .\\${r.offline.file} -Algorithm SHA256</code><code>${r.offline.sha256}</code>` : ""}<p class="small">${t("校验不符时停止运行；保留系统安全防护。","Stop if a hash differs; retain system protections.")}</p></details></div>
<div class="download-panel source-panel"><span class="release-badge source-badge">${t("当前源码","Current source")} · main</span><h3>${t("重开研究，先看策略","Strategy first on reopen")}</h3><p>${t("CPU 与 GPU 可直接保存策略。重开研究时先看行动频率，再按节点读取 EV 和权益。数值尚未就绪时不会显示为零。官网示例使用独立研究档回放。","CPU and GPU studies can save strategy directly. On reopen, inspect action frequencies while EV and equity load for the selected node. Pending values are not treated as zero. The example on this site replays a separate saved study.")}</p>
<p>${t("NVIDIA GPU Beta 只支持兼容 CUDA/NVML 的特定双人、无抽水、等有效筹码翻牌模型，默认 FP32。受限或量化归档按实际精度说明。","NVIDIA GPU Beta requires supported CUDA/NVML and compatible two-player, no-rake, equal-stack flop models; FP32 is the default. Archive limitations and precision are reported separately.")}</p>${link(docs+"docs/current-status.md",t("当前能力与版本身份","Current scope and version identity"),arrowOut)}${link("known-issues/",t("已知问题与恢复指引","Known issues and recovery"))}${link("windows/",t("安装、升级与回退","Install, update and roll back"))}</div></div>
${agentSetup(t)}`}
</section>

<section class="dev-section home-section"><div class="wrap"><div class="section-head"><div class="eyebrow">${t("工程与协作","ENGINEERING & CONTRIBUTION")}</div><h2>${t("独立计算核心，统一研究接口。","Independent solver, shared research interface.")}</h2><p>${t("产品、数值内核与训练对手按职责维护；研究界面和 Agent 复用同一服务。","The product, numerical engine and practice opponent have separate responsibilities; the workbench and agents share a research service.")}</p></div>
<div class="repo-grid"><article><b>AskSolver</b><p>${t("桌面、研究工作台、AI 接口与发行。","Desktop workbench, research interface and releases.")}</p>${link(repo,t("产品源码","Product source"),arrowOut)}</article><article><b>AskSolver-Core</b><p>${t("CPU / CUDA、算法、存档、性能基准。","CPU / CUDA, algorithms, storage and benchmarks.")}</p>${link(repo+"-Core",t("计算内核","Solver core"),arrowOut)}</article><article><b>AskSolver-Bot</b><p>${t("练习对手、策略包和离线评估。","Practice opponents, strategies and offline evaluation.")}</p>${link(repo+"-Bot",t("Bot 仓库","Bot repository"),arrowOut)}</article></div><div class="dev-links">${link(docs+"CONTRIBUTING.md",t("开发与贡献","Contribute"),arrowOut)}${link(docs+"docs/architecture.md",t("架构","Architecture"),arrowOut)}${link(docs+"docs/site-release.md",t("发行与证据","Release evidence"),arrowOut)}${link("performance/",t("性能报告","Benchmarks"))}</div></div></section>
</main>
<footer class="home-footer"><div class="wrap"><div>${brand}<p>${t("仅供离桌研究与学习，不用于实时辅助。","For off-table research and learning only. No real-time assistance.")}</p></div><div class="links"><a href="${repo}">GitHub</a><a href="${docs}docs/README.md">${t("文档","Docs")}</a><a href="${root}llms.txt">llms.txt</a><a href="${repo}/issues/new?template=bug.yml">${t("报告问题","Report issue")}</a><a href="${repo}/issues/new?template=collaboration.yml">${t("参与协作","Contribute")}</a></div></div></footer>
<dialog aria-label="${t("工作台大图","Workbench image")}" id="viewer"><div class="viewer-bar"><span>${t("实际工作台","Real workbench")}</span><button id="scale" aria-label="${t("切换原始大小","Toggle actual size")}">＋/−</button><button id="close" aria-label="${t("关闭","Close")}">×</button></div><div class="viewport" tabindex="0"><img alt=""></div></dialog>
</body></html>
`;
}
