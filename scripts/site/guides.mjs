import { browserAsset } from "./browser-assets.mjs";
import { sandbox } from "./sandbox.mjs";
import { brandAsset, shareAsset } from "./brand.mjs";
import { performanceGuide } from "./performance.mjs";
import { studySlugs, studyGuide } from "./study-guides.mjs";
import { agentSetup, desktopCopy, base, repo, release as r, showcase } from "./content.mjs";
import { withdrawn, withdrawal, windowsStatus } from "./withdrawal.mjs";

export const slugs = ["windows/", "known-issues/", "quick-start/", "performance/", ...studySlugs, "sandbox/"];
const dir = repo + "/releases/download/" + r.tag + "/";
const link = (url, label) => `<a class="link" href="${url}">${label}</a>`;

function desktopSetup(t) {
  const copy = desktopCopy(t);
  return [
    [t("选择独立安装包", "Use the standalone installer"), copy.runtime, copy.workspace],
    [t("核对文件再启动", "Verify the download"),
      t("在下载目录打开 PowerShell。将 EXE 和选装的 Skill ZIP 的哈希与本版 SHA256.txt 中的同名条目逐一核对。",
        "In the download folder, open PowerShell. Compare the EXE and optional skill ZIP hashes with their matching entries in this release’s SHA256.txt."),
      `<code>Get-FileHash .\\${r.file} -Algorithm SHA256</code>`,
      `<code>Get-FileHash .\\${r.skill} -Algorithm SHA256</code>`, copy.publisher],
    [t("安装和重开", "Install and reopen"), copy.reopen, `<code>${copy.executable}</code>`,
      t("请勿手动解压更新 ZIP 覆盖旧安装，勿将 v0.3.9 作为回退版本。", "Do not unpack the update ZIP over an existing installation or roll back to v0.3.9.")],
    [t("开始研究", "Start a study"), copy.boundary],
  ];
}

export function guide(slug, en) {
  if (slug === "sandbox/") return sandbox(en);
  const t = (zh, us) => (en ? us : zh);
  const known = slug === "known-issues/";
  const setup = slug === "windows/";
  const notice = withdrawal(t);
  const perf = setup && withdrawn ? windowsStatus(t) : known ? {
    heading: t("已知问题与恢复指引","Known issues and recovery"),
    title: t("AskSolver 已知问题及安全恢复","AskSolver known issues and safe recovery"),
    desc: t("查看 AskSolver 的版本问题及保护本地研究文件的恢复指引。","Find release issue reporting and safe local study recovery guidance for AskSolver."),
    aside: `<h2>${t("官方入口","Official sources")}</h2><p>${link("../windows/",withdrawn ? notice.status : t("Windows 安装与校验指南","Windows installation and verification"))}</p>${withdrawn ? "" : `<p>${link(repo+"/releases",t("正式版本","Stable releases"))}</p>`}<p>${link(repo+"/issues","GitHub Issues")}</p>`,
    steps: [
      [notice.status, notice.problem, notice.safety],
      [t("应用无法更新或启动到预期版本","Update or startup issues"),t("保留原有研究文件和安装包，先检查产品显示的实际版本。不要删除本地研究库、手工修改更新状态或关闭签名校验。","Keep your studies and installers. First check the version actually running. Do not delete the study library, hand-edit update state, or disable signature checks.")],
      [t("报告问题","Report an issue"),t("在 GitHub 记录实际版本、复现步骤和错误信息。确认截图与日志中没有 API 密钥或私人研究数据再上传。旧客户端不一定支持独立公告，本页可通过浏览器直接访问。","Report the actual version, reproduction steps and error in GitHub Issues. Remove API keys and private study data before attaching logs or screenshots. Older clients may not support independent announcements; this page remains directly accessible in a browser.")]
    ],
  } : slug === "performance/" ? performanceGuide(t, link) : studyGuide(slug, t, link);
  const root = en ? "../../" : "../";
  const home = base + (en ? "en/" : "");
  const url = home + slug;
  const image = base + "media/" + shareAsset(en);
  const heading = perf ? perf.heading : setup
    ? t("安装与校验", "Install and verify")
    : t("用一手 AA 研究河牌", "Study pocket aces on the river");
  const title = perf ? perf.title : setup
    ? t(
        "AskSolver Windows 独立安装包、文件校验与工作区",
        "AskSolver for Windows | Verify the installer and keep your studies",
      )
    : t(
        "德州扑克河牌求解教程｜范围、行动树与 EV · AskSolver",
        "River poker solver tutorial | Ranges, bet sizes and EV · AskSolver",
      );
  const desc = perf ? perf.desc : setup
    ? t(
        "核对 Windows x64 独立 EXE 与研究 Skill 的 SHA-256，安装内置 CEF 的 DesktopV1 并保留原工作区。",
        "Verify the standalone Windows x64 EXE and research skill, install DesktopV1 with bundled CEF, and keep existing workspaces intact.",
      )
    : t(
        "用 AA、QQ 对 KK 练习单挑河牌求解。设置带权范围和半池下注，读取组合频率和行动 EV，再用完整案例比较三种下注尺度。",
        "Solve AA and QQ against KK on the river. Enter weighted ranges, build a half-pot bet, read action EV and compare three bet sizes in a second example.",
      );
  const steps = perf ? perf.steps : setup && !r.offline ? desktopSetup(t) : setup
    ? [
        [
          t("核对文件再启动", "Verify the download"),
          ...(r.manualInstall ? [t(
            "请手动下载 EXE。v0.3.9 启用独立工作区，不向旧版本提供增量更新。",
            "Please download the EXE manually. This release uses a separate workspace. Earlier versions cannot receive v0.3.9 through delta updates.",
          )] : []),
          t(
            "已安装 Microsoft Edge WebView2 运行时，选标准版。缺少运行时或要离线装机，选完整离线版，内含微软 x64 安装器。两版任选一个。在下载目录打开 PowerShell，按所选文件名执行命令，与 SHA256.txt 中同名文件比对。",
            "Choose the standard EXE if Microsoft Edge WebView2 is installed. Otherwise choose the offline EXE, which includes the Microsoft x64 runtime installer. Run the matching command in PowerShell in the download folder and compare it with SHA256.txt.",
          ),
          `<code>Get-FileHash .\\${r.file} -Algorithm SHA256</code>`,
          `<code>Get-FileHash .\\${r.offline.file} -Algorithm SHA256</code>`,
          t(
            "两版 EXE 均未附 Windows 发布者签名，可能提示未知发布者。保留系统安全设置。来源存疑或哈希不符时请停止运行。",
            "Neither EXE has a Windows publisher signature. Windows may show an unknown publisher. Keep security protections enabled. Stop if you cannot verify the source or the hash.",
          ),
        ],
        [
          t("保留原来的研究", "Keep your studies"),
          t(
            "研究保存在 %LOCALAPPDATA%\\AskSolver\\PolicyV1。旧工作区保留，数据不会自动迁移。CPU 与 GPU 可直接保存策略。重开研究时先看行动频率，再按节点读取 EV 和权益。数值尚未就绪时不会显示为零。",
            "Studies use %LOCALAPPDATA%\\AskSolver\\PolicyV1. Older workspaces stay in place without automatic migration. CPU and GPU studies can save strategy directly. On reopen, inspect action frequencies while EV and equity load for the selected node. Pending values are not treated as zero.",
          ),
        ],
        [
          t("离线使用与更新", "Work offline and get updates"),
          t(
            "断网时仍能打开本地研究和运行 CPU 求解。联网后，可在研究配置的「更多」里检查更新或关闭自动检查。确认下载后，下次启动会验证新版。",
            "Saved studies and CPU solves work offline. In study setup, More (更多) lets you check for updates or disable automatic checks. After you approve the download, AskSolver verifies the update on the next launch.",
          ),
          t(
            "本次未完成全套 Windows 安装验收。两个安装包都需要 WebView2，离线版附带运行时安装器。若启动失败，请使用微软官方 Evergreen 安装器修复 WebView2。",
            "Full Windows installation testing was not completed. Both editions require WebView2. The offline EXE includes the runtime installer. If startup fails, repair WebView2 with the Microsoft Evergreen installer.",
          ),
        ],
        [
          t("新版启动失败怎么办？", "What if an update fails?"),
          t(
            "新版试启动失败时，程序会回到可用版本。如果升级成功后发现问题，且仍有可回退版本，可在「更多」选择「回退版本」，下次启动生效。版本回退不会帮你恢复误删的研究，请在研究库的回收区查找。",
            "A failed trial launch returns to the working version. If an earlier version is available after an upgrade, choose Roll back (回退版本) in More and relaunch. For a deleted study, use recovery in the study library instead.",
          ),
        ],
      ]
    : [
        [
          t("输入双方范围", "Enter two ranges"),
          t(
            "在「局面与双方范围」设置两人河牌局面。底池为 2 bb，双方有效后手 10 bb。按示例分别填入先行动方 OOP 和后行动方 IP 的范围。",
            "Start a heads-up river study in 局面与双方范围. Set the pot to 2 bb and the effective stack to 10 bb. Enter separate ranges for the out-of-position (OOP) and in-position (IP) players.",
          ),
          t(
            "QcQd:50 表示 Q♣Q♦ 以一半权重进入范围。下注频率要等求解后再看。",
            "QcQd:50 gives Q♣Q♦ half weight in the input range. You will read the betting frequency after solving.",
          ),
        ],
        [
          t("只允许一次半池下注", "Allow one half-pot bet"),
          t(
            "在「行动树」将 OOP 河牌下注设为 50%，即 1 bb。OOP 过牌后 IP 的下注栏和双方加注栏均留空。切到「计算」，选择 CPU，点击「预检资源」，通过后点击「开始分析并保存」。",
            "In 行动树 set the OOP river bet to 50% (1 bb). Leave the IP bet after a check and both raise menus empty. In 计算 choose CPU, run preflight (预检资源), then solve and save (开始分析并保存).",
          ),
        ],
        [
          t("从 AA 切换到 KK", "Follow the bet to KK"),
          t(
            "在矩阵选 AA，再选 QQ，比较过牌与下注的频率和行动 EV。沿 1 bb 下注进入下一节点，查看 KK 的跟注与弃牌。要重看这手牌，可以从「打开研究」返回存档。",
            "Select AA and QQ in the grid. Compare check and bet frequencies and the EV of each action. Follow the 1 bb bet to see how KK calls or folds. Reopen the saved result from 打开研究.",
          ),
        ],
        [
          t("再试官网的三种尺度", "Try three bet sizes"),
          t(
            "另建无抽水河牌研究，牌面 Q♥ 8♥ 5♣ 2♠ J♦，底池 10 bb，有效后手 30 bb。使用下方范围，OOP 下注设为 33%、75%、125%，OOP 过牌后 IP 可下注 75%，双方不加注。",
            "Start a separate no-rake river study on Q♥ 8♥ 5♣ 2♠ J♦ with 10 bb in the pot and 30 bb effective. Use the ranges below. Allow OOP to bet 33%, 75% or 125% and IP to bet 75% after a check. Disable raises.",
          ),
          t(
            "官网 CPU 示例在这三个分支的 IP 整体跟注率依次为 ",
            "In the recorded CPU example, IP calls across the whole range at ",
          ) +
            showcase.actions.map((a) => a.call + "%").join(t("、", ", ")) +
            t(
              "。它们只描述这组范围和行动树。",
              " respectively. These results apply only to these inputs.",
            ),
          [
            link(root + "media/OOP.txt", "OOP · 377"),
            link(root + "media/IP.txt", "IP · 264"),
            link(root + "media/case.json", t("完整参数", "Inputs")),
            link("../#case", t("对照频率", "Compare frequencies")),
          ].join("　"),
        ],
      ];
  const breadcrumbs = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      ["AskSolver", home],
      [heading, url],
    ].map(([name, item], i) => ({
      "@type": "ListItem",
      position: i + 1,
      name,
      item,
    })),
  };
  return `<!doctype html>
<html lang="${t("zh-Hans", "en")}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${desc}">
<meta name="robots" content="max-image-preview:large">
<link rel="canonical" href="${url}">
<link rel="alternate" hreflang="zh-Hans" href="${base}${slug}">
<link rel="alternate" hreflang="en" href="${base}en/${slug}">
<link rel="alternate" hreflang="x-default" href="${base}${slug}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="AskSolver">
<meta property="og:url" content="${url}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${desc}">
<meta property="og:image" content="${image}">
<meta name="twitter:title" content="${title}">
<meta name="twitter:description" content="${desc}">
<link rel="help" type="text/plain" href="${root}llms.txt" title="AskSolver documentation">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${image}">
<link rel="icon" href="${root}media/${brandAsset}" type="image/svg+xml">
<link rel="stylesheet" href="${root}${browserAsset("site.css")}">
${setup && !withdrawn ? `<script defer src="${root}${browserAsset("install.js")}"></script>\n` : ""}<script type="application/ld+json">${JSON.stringify(breadcrumbs)}</script>
</head>
<body class="manual">
<header><div class="wrap bar">
<a class="brand" href="../"><img src="${root}media/${brandAsset}" alt="" width="40" height="40">AskSolver</a>
<a class="lang" href="${root}${t("en/", "")}${slug}" hreflang="${t("en", "zh-Hans")}">${t("English", "中文")}</a>
</div></header>
<main class="wrap">
<div class="trail"><a href="../">${t("首页", "Home")}</a>　/　${t("使用指南", "Guides")}</div>
<h1>${heading}</h1>
${withdrawn && !setup && !known ? `<p class="trail"><a href="../windows/">${notice.status} · ${t("查看工作区保护说明", "How to keep your workspace")}</a></p>` : ""}
<div class="instructions">
<aside>${perf ? perf.aside :
    setup
      ? `<h2>AskSolver ${r.tag}</h2>
<p>${r.platform} · ${(r.bytes / 1e6).toFixed(2)} MB</p>
<a class="primary" href="${dir}${r.file}">${r.offline ? t("下载标准版", "Standard EXE") : t("下载 EXE", "Download EXE")} ↓</a>
<p>SHA-256</p><code>${r.sha256}</code>
${r.offline ? `<p>${link(dir + r.offline.file, t("完整离线版", "Offline EXE") + " · " + (r.offline.bytes / 1e6).toFixed(2) + " MB")}</p>
<p>SHA-256</p><code>${r.offline.sha256}</code>
` : ""}${agentSetup(t)}
${link(dir + "SHA256.txt", "SHA256.txt")}　${link(repo + "/releases/tag/" + r.tag, t("发布说明", "Release notes"))}`
      : `<h2>${t("河牌设置", "River setup")}</h2>
<div class="board"><span class="c">2♣</span><span class="d">3♦</span><span class="h">7♥</span><span class="s">9♠</span><span class="c">J♣</span></div>
<p>${t("底池", "Pot")} 2 bb　${t("有效后手", "Effective")} 10 bb</p>
<p>OOP</p><code>AcAd:100,QcQd:50</code><p>IP</p><code>KcKd:100</code>
${link(root + "examples/river-ranges.txt", t("打开范围文本", "Open range text"))}`
  }</aside>
<ol>${steps.map(([title, ...lines]) => `<li><h2>${title}</h2>${lines.map((line) => (line.startsWith("<code>") ? line : `<p>${line}</p>`)).join("")}</li>`).join("")}</ol>
</div>
<div class="next">${link("../", t("← 返回首页", "← Home"))}${slug === "quick-start/" ? link("../study-first-query/", t("读懂第一次河牌查询", "Read your first river query")) : slug === "performance/" ? link("../study-gpu-benchmark/", t("理解 GPU 首查时间", "Understanding GPU time to first query")) : ""}${setup ? link("../quick-start/", t("河牌入门 →", "River tutorial →")) : link("../windows/", withdrawn ? t("撤回说明 →", "Withdrawal notice →") : t("安装与校验 →", "Install and verify →"))}</div>
</main>
</body></html>
`;
}
