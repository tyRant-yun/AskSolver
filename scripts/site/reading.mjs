import { base, release, repo, withdrawn } from "./content.mjs";
import { brandAsset, shareAsset } from "./brand.mjs";
import { browserAsset } from "./browser-assets.mjs";
import { metadata } from "./shell.mjs";
import { example } from "./case-readings.mjs";
import { startReading } from "./reading-start.mjs";
import { practiceReading } from "./reading-practice.mjs";
import { researchReading } from "./reading-research.mjs";
import { block } from "./reading-blocks.mjs";

const text = (en) => (zh, us) => (en ? us : zh);
const articles = (t) => [
  ...startReading(t),
  ...practiceReading(t),
  ...researchReading(t),
];
export const readingSlugs = [
  "about/",
  "learn/",
  ...articles(text(false)).map((a) => a.slug),
];
const documentation = repo + "/blob/main/";
const core = repo + "-Core/blob/";
const primary = {
  wizard: "https://help.gtowizard.com/how-to-build-custom-solutions/",
  wizLock: "https://help.gtowizard.com/how-to-use-nodelocking/",
  worker:
    core + "0b40e76c96f025662b3861d43e2572e0080f4d56/cuda/worker/worker.py",
  legacy: core + "5ea7da55b22f8fcb798d9fd50eca5e739417bb5f/cuda/worker/game.py",
  cpu:
    core +
    "1b76258357e59e7d560677fc1330608f7188faec/benchmarks/flop_save/README.md",
  gpu:
    core +
    "277d4a1d0a33339a4708668a37a45bee253cea53/benchmarks/tts/w4/paper.zh-CN.md",
};
export const readingExternals = {
  "asksolver-vs-gto-wizard/": [primary.wizard, primary.wizLock],
  "gpu-memory/": [primary.worker, primary.legacy],
  "cpu-vs-gpu/": [primary.cpu, primary.gpu],
};
function sources(t) {
  return {
    manual: [
      documentation + "docs/user/README.md",
      t("桌面使用手册", "Desktop manual"),
    ],
    archive: [
      documentation + "docs/design/policy-publication-lifecycle.md",
      t("策略存档的生命周期", "Policy archive lifecycle"),
    ],
    inputs: ["../quick-start/", t("复现双方输入", "Both input ranges")],
    sample: ["../sandbox/", t("公开示例牌局", "Public study")],
    license: [
      documentation + "LICENSE-SCOPE.md",
      t("开源许可与例外", "Licensing scope"),
    ],
    window: [
      documentation + "docs/examples/postflop-window-lock.md",
      t("CPU 窗口锁点", "Bounded CPU node locks"),
    ],
    pair: [
      documentation + "docs/research/paired-node-lock.md",
      t("配对实验", "Paired experiments"),
    ],
    agent: [
      documentation + "docs/research-agent.md",
      t("CLI 与 MCP 协议", "CLI and MCP guide"),
    ],
    evidence: [
      documentation + "skills/asksolver-research/references/evidence.md",
      t("证据查询与节点路径", "Evidence and paths"),
    ],
    skill: [
      documentation + "skills/asksolver-research/SKILL.md",
      t("研究 Skill", "Research skill"),
    ],
    memory: [
      documentation + "scripts/site/reproduce-memory.py",
      t("复算表中数据 · Python", "Reproduce the table · Python"),
    ],
    wizard: [primary.wizard, "GTO Wizard · Solution Builder"],
    wizLock: [primary.wizLock, "GTO Wizard · Nodelocking"],
    worker: [primary.worker, "Core · 0b40e76"],
    legacy: [primary.legacy, "Core · 5ea7da5"],
    cpu: [primary.cpu, t("CPU 保存实测", "CPU timing data")],
    gpu: [primary.gpu, t("GPU W4 原始论文", "GPU W4 paper")],
  };
}
const topics = (t) => ({
  start: t("工具选择", "Choose a solver"),
  practice: t("读解与复盘", "Read a solution"),
  ai: t("AI 与研究接口", "AI and MCP"),
  hardware: t("性能与硬件", "Hardware and benchmarks"),
});
const anchor = ([url, label]) => `<a href="${url}">${label}</a>`;
const directory = (t) => ({
  "about/": t("产品与使用边界", "Product facts"),
  "learn/": t("学习中心", "Learning center"),
  "performance/": t("CPU 保存与首查实测", "CPU save and first-query times"),
  "study-gpu-benchmark/": t("如何读 GPU 基准数据", "Reading GPU benchmarks"),
  "windows/": t("安装与校验", "Install and verify"),
  "known-issues/": t("已知问题与恢复", "Known issues and recovery"),
  "quick-start/": t("复现一手 HU 3-bet 底池", "Recreate the 3-bet study"),
  "sandbox/": t("浏览已解牌局", "Explore the solved hand"),
  ...Object.fromEntries(articles(t).map((a) => [a.slug, a.heading])),
});
function facts(t) {
  const platform = withdrawn ? "Windows" : release.platform;
  const rows = [
    [
      t("维护者", "Maintainer"),
      "Bruce · tyRant-yun",
      [repo, t("项目源代码", "Project source")],
    ],
    [
      t("桌面版", "Desktop"),
      withdrawn
        ? t("暂停分发", "Distribution paused")
        : release.tag + " · " + platform,
      ["../windows/", t("安装与校验", "Install and verify")],
    ],
    [
      t("游戏范围", "Game"),
      t(
        "无限注德州扑克，双人翻后。多人的翻前背景不会生成多人翻后解。",
        "Heads-up no-limit Hold’em after the flop. A multi-player preflop history still leads to a two-player solve.",
      ),
      ["../quick-start/", t("示例输入", "Sample ranges")],
    ],
    [
      t("本地计算", "Local solving"),
      t(
        "CPU 可从翻牌、转牌或河牌开始。GPU Beta 仅支持满足条件的 NVIDIA 设备与无抽水、等有效筹码的双人翻牌局面。",
        "CPU studies can begin on any postflop street. GPU Beta covers eligible rake-free, equal-stack heads-up flops on supported NVIDIA hardware.",
      ),
      ["../cpu-vs-gpu/", t("选择后端", "Device guide")],
    ],
    [
      t("网页体验", "Browser study"),
      t(
        `公开示例来自 ${example.version}。可以探索翻牌与转牌，无需账号。修改范围、计算河牌或创建新解请用桌面应用。`,
        `The fixed example comes from ${example.version}. Explore the flop and turn without an account. Use desktop for custom ranges, river solves and new studies.`,
      ),
      ["../sandbox/", t("查看示例", "Open example")],
    ],
    [
      t("AI 与隐私", "AI and privacy"),
      t(
        "本地求解和查解无需模型。内置助手和 CLI / MCP 接入按需使用。外部服务商可能收到问题与选定上下文并收取 API 费用。",
        "Local solving and inspection need no model. The coach and CLI / MCP integrations are optional. A provider may receive questions and selected context and charge for API use.",
      ),
      ["../mcp/", t("权限说明", "Permissions")],
    ],
    [
      t("许可", "License"),
      t(
        "第一方软件采用 AGPL-3.0-or-later。外部数据、第三方组件和媒体分别适用其许可条款。",
        "First-party software uses AGPL-3.0-or-later. Separate terms apply to external data, third-party components and media.",
      ),
      sources(t).license,
    ],
  ];
  return `<dl class="read-facts">${rows.map(([k, v, link]) => `<div><dt>${k}</dt><dd>${v} ${anchor(link)}</dd></div>`).join("")}</dl>
    <p>${t("查看项目分工与当前支持范围", "Check repository roles and current capabilities")}　${anchor([documentation + "docs/current-status.md", t("版本与能力", "Capability matrix")])} · ${anchor([repo + "-Core", "Core"])} · ${anchor([repo + "-Bot", "Bot"])}</p>`;
}

function index(t) {
  const items = articles(t);
  return `<div class="read-jump">${Object.entries(topics(t))
    .map(([key, name]) => anchor(["#" + key, name]))
    .join("")}</div>
    ${Object.entries(topics(t))
      .map(
        ([key, name], i) => `<section id="${key}" class="reading-shelf">
      <h2><span>0${i + 1}</span> ${name}</h2><div>${items
        .filter((a) => a.section === key)
        .map(
          (a) =>
            `<a class="read-row" href="../${a.slug}"><strong>${a.heading}</strong><span>${a.description}</span><i aria-hidden="true">↗</i></a>`,
        )
        .join("")}</div>
    </section>`,
      )
      .join("")}`;
}

export function readingPage(slug, en) {
  const t = text(en),
    dir = directory(t),
    learn = slug === "learn/",
    about = slug === "about/";
  const root = en ? "../../" : "../",
    home = base + (en ? "en/" : ""),
    url = home + slug;
  const item = articles(t).find((a) => a.slug === slug);
  const page = learn
    ? {
        heading: t("从一个问题开始复盘", "Start with a poker question"),
        title: t("德州扑克翻后学习中心", "Postflop poker learning center"),
        description: t(
          "查找双人翻后复盘教程，比较求解器、权益与 EV、AI 接入、Node Lock 及 CPU 和 GPU 实测。",
          "Practical guides to heads-up postflop study. Choose a solver, interpret EV, test a node lock, connect AI or compare CPU and GPU evidence.",
        ),
        lead: t(
          "从一手双人 3-bet 底池开始，跟着行动线读一次策略。也可以直接选一个问题，查看原始输入、计算依据和适用条件。",
          "Walk through one heads-up 3-bet pot, or pick a question below. Each guide points back to the inputs, evidence and limits of the answer.",
        ),
        next: ["about/", "performance/", "study-gpu-benchmark/"],
      }
    : about
      ? {
          heading: t("AskSolver 能做什么？", "What does AskSolver do?"),
          title: t(
            "关于 AskSolver · 平台、能力与许可",
            "About AskSolver · Platform, scope and licensing",
          ),
          description: t(
            "AskSolver 是用于离桌复盘的免费开源 Windows 单挑翻后求解器。查看系统要求、GPU Beta、AI 费用、样本版本和许可范围。",
            "AskSolver is a free open-source Windows solver for heads-up postflop study. Check supported games, GPU Beta, sample versions, AI costs and licensing.",
          ),
          lead: t(
            "AskSolver 是免费的开源德州扑克翻后求解器。你可以在 Windows 本机设置双方范围与下注树，计算策略，再用 AI 解释具体决策。仅供离桌学习、复盘和研究，禁止在对局中用作实时辅助。",
            "AskSolver is a free open-source poker solver for Windows. Set both ranges and the betting tree, solve locally and optionally ask an AI coach to explain a decision. Use it for off-table study, review and research only. Real-time assistance during play is prohibited.",
          ),
          next: ["learn/", "local-vs-library/", "known-issues/"],
        }
      : item;
  if (!page) throw new Error("Unknown reading page: " + slug);
  const title = about ? page.title : page.title + " · AskSolver";
  const trail = [
    ["AskSolver", home],
    ...(item ? [[dir["learn/"], home + "learn/"]] : []),
    [page.heading, url],
  ];
  const crumbs = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: trail.map(([name, href], i) => ({
      "@type": "ListItem",
      position: i + 1,
      name,
      item: href,
    })),
  };
  const data = {
    "@context": "https://schema.org",
    "@type": item ? "Article" : learn ? "CollectionPage" : "AboutPage",
    name: page.heading,
    url,
    inLanguage: t("zh-Hans", "en"),
    description: page.description,
    about: {
      "@id": base + "#software",
      "@type": "SoftwareApplication",
      name: "AskSolver",
      url: base,
    },
    ...(item
      ? {
          headline: item.heading,
          mainEntityOfPage: url,
          image: base + "media/" + shareAsset(en),
          datePublished: "2026-12-30",
          author: { "@type": "Organization", name: "AskSolver", url: repo },
          citation: item.sources.map(
            (key) => new URL(sources(t)[key][0], url).href,
          ),
        }
      : {}),
  };
  const json = (o) =>
    `<script type="application/ld+json">${JSON.stringify(o).replaceAll("<", "\\u003c")}</script>`;
  return `<!doctype html>
<html lang="${t("zh-Hans", "en")}"><head>
${metadata(en, slug, title, page.description).replace('content="website"', item ? 'content="article"' : 'content="website"')}
<link rel="icon" href="${root}media/${brandAsset}" type="image/svg+xml">
<link rel="stylesheet" href="${root}${browserAsset("site.css")}">
<link rel="help" type="text/plain" href="${root}llms.txt" title="AskSolver">
${json(crumbs)}
${json(data)}
</head>
<body class="reading-site">
<a class="read-skip" href="#content">${t("跳至正文", "Skip to content")}</a>
<div class="read-width">
<nav class="read-nav" aria-label="${t("主导航", "Main")}">
  <a class="read-brand" href="../"><img src="${root}media/${brandAsset}" alt="" width="32" height="32">AskSolver</a>
  ${anchor(["../learn/", dir["learn/"]])}
  <a href="${root}${en ? "" : "en/"}${slug}" lang="${t("en", "zh-Hans")}" hreflang="${t("en", "zh-Hans")}">${t("English", "中文")}</a>
</nav>
<main id="content">
${withdrawn ? `<p><a href="../windows/">${t("v0.3.9 已撤回", "v0.3.9 withdrawn")}</a></p>` : ""}
<div class="read-intro">
  <div class="read-kicker">${item ? topics(t)[item.section] : dir[slug]}</div>
  <h1>${page.heading}</h1>
${item ? `<div class="read-byline">AskSolver · <time datetime="2026-12-30">2026-12-30</time></div>` : ""}
  <p>${page.lead}</p>
${learn ? `<div class="read-start">${anchor(["../quick-start/", t("跟着示例走一遍", "Follow the tutorial") + " →"])} ${anchor(["../sandbox/", dir["sandbox/"] + " ↗"])}</div>` : ""}
</div>
${
  item
    ? `<div class="read-columns">
  <aside><nav aria-label="${t("本页目录", "On this page")}"><b>${t("本页目录", "On this page")}</b>${item.parts.map(([h], i) => anchor(["#part-" + (i + 1), h])).join("")}</nav></aside>
  <article>${item.parts.map(([heading, body, figure], i) => `<section id="part-${i + 1}"><h2>${heading}</h2><p>${body}</p>${figure ? block(figure, t) : ""}</section>`).join("\n")}
  <section class="read-sources"><h2>${t("资料与复核", "Sources and checks")}</h2><ul>${item.sources.map((k) => `<li>${anchor(sources(t)[k])}</li>`).join("")}</ul></section></article>
</div>`
    : learn
      ? index(t)
      : facts(t)
}
<nav class="read-next" aria-label="${t("接着读", "Read next")}"><b>${t("接着读", "Read next")}</b>
${page.next.map((key) => anchor(["../" + key, dir[key] + " →"])).join("")}</nav>
</main>
<div class="read-end"><span>AskSolver · ${t("仅供离桌研究", "Off-table study only")}</span>
${anchor(["../about/", dir["about/"]])} ${anchor(["../windows/", dir["windows/"]])} ${anchor([repo, "GitHub ↗"])}</div>
</div>
</body></html>
`;
}
