import { catalog, sample } from "./check-samples.mjs";
import { browserAsset } from "./browser-assets.mjs";
import { readingPage, readingSlugs } from "./reading.mjs";
import { sandbox } from "./sandbox.mjs";
import { brandAsset, shareAsset } from "./brand.mjs";
import { performanceGuide } from "./performance.mjs";
import { studySlugs, studyGuide } from "./study-guides.mjs";
import { agentSetup, desktopCopy, base, repo, release as r } from "./content.mjs";
import { withdrawn, withdrawal, windowsStatus } from "./withdrawal.mjs";

export const slugs = ["windows/", "known-issues/", "quick-start/", "performance/", ...studySlugs, "sandbox/", ...readingSlugs];
const dir = repo + "/releases/download/" + r.tag + "/";
const link = (url, label) => `<a class="link" href="${url}">${label}</a>`;

function studyRanges(t) {
  const { root } = sample("astra-root.json", catalog.cases.astra.paths.root.sha256);
  const fields = root.original.rows.map((rows, seat) => {
    const title = seat === 0 ? "BB · OOP" : "BTN · IP";
    const weights = rows.map(([combo, reach]) => {
      if (!/^([AKQJT2-9][cdhs]){2}$/.test(combo) || !(reach > 0 && reach <= 1)) throw Error("Invalid root range");
      return combo + ":" + Number((100 * reach).toFixed(8));
    });
    return `<label>${title} · ${weights.length}<textarea readonly rows="4" spellcheck="false">${weights.join(", ")}</textarea></label>`;
  });
  return `<details class="study-ranges"><summary>${t("复制双方翻牌范围","Copy the flop ranges")}</summary>
<p>${t("展开后分别全选并复制到桌面版的百分比输入框。权重已排除与翻牌冲突的组合，仅适用于该翻牌。","Select all in each field and copy to the desktop range editor in percent mode. These weights exclude cards blocked by this flop. Use them only on this board.")}</p>
${fields.join("")}</details>`;
}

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
  if (readingSlugs.includes(slug)) return readingPage(slug, en);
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
    : t("从翻牌走到转牌", "From the flop to the turn");
  const title = perf ? perf.title : setup
    ? t(
        "AskSolver Windows 独立安装包、文件校验与工作区",
        "AskSolver for Windows | Verify the installer and keep your studies",
      )
    : t(
        "HU 3-bet 底池｜范围、转牌与 EV · AskSolver",
        "HU 3-bet pot | Ranges, turn cards and EV · AskSolver",
      );
  const desc = perf ? perf.desc : setup
    ? t(
        "核对 Windows x64 独立 EXE 与研究 Skill 的 SHA-256，安装内置 CEF 的 DesktopV1 并保留原工作区。",
        "Verify the standalone Windows x64 EXE and research skill, install DesktopV1 with bundled CEF, and keep existing workspaces intact.",
      )
    : t(
        "比较 49 张转牌，读懂 77 面对满池时的权益与跟注 EV，再在桌面端建立自己的研究。",
        "Explore 49 turns, compare equity and call EV for pocket sevens against a pot-sized bet, then set up your own solve on desktop.",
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
       [t("先看起手范围","Inspect both ranges"),t("单挑，BB 在前、BTN 在后。点开策略矩阵中的 77，再在组合区选择 7♠7♥。切到详情，比较双方的权益曲线。","Heads up, BB acts before BTN. Select 77 in the strategy matrix and inspect 7♠7♥. Open Range details to compare equity curves.")],
       [t("选一张转牌","Pick a turn"),t("翻牌下注 33% 底池，BTN 跟注。公开牌报告列出 49 张候选牌。转牌 A♣ 上，BB 范围有 66.31% 继续下注，但 7♠7♥ 有 83.36% 选择过牌。","Bet 33% pot on the flop and call as BTN. Explore 49 cards in the report. On A♣, BB bets 66.31% of the range while 7♠7♥ checks 83.36%."),link("../sandbox/?case=astra&amp;node=1-1-ac",t("查看 A♣","Inspect A♣"))],
       [t("比较行动 EV","Compare action EV"),t("过牌后对手打满池。7♠7♥ 有 40.84% 权益，跟注 EV 却是 −1.85 bb。还有河牌行动，跟注不能保证摊牌。换成 9♦9♠，跟注和弃牌已接近打平。","Check and face a pot-sized bet. 7♠7♥ has 40.84% equity but a call EV of −1.85 bb. There is another street to play. Switch to 9♦9♠ and compare its near-break-even call with folding."),link("../sandbox/?case=astra&amp;node=1-1-ac-0-2&amp;combo=7s7h&amp;compare=9d9s",t("查看跟注 EV","Inspect call EV"))],
       [t("在桌面版计算河牌","Solve the river on desktop"),t("网页只提供翻牌与转牌选定分支。这份解计算了 448 轮，未评估全局精度。安装桌面版后新建研究，输入牌面、底池、后手和双方范围，配置各街行动树，预检资源后计算并保存。可从翻牌 33% 和 75%、转牌 40% 和 100% 底池开始。范围、加注和停止条件会影响结果。","Online coverage ends on the turn. This 448-iteration study has no global accuracy assessment. On desktop create a study with the board, pot, stacks and both ranges. Configure the tree, check resources, then solve and save. Start with 33% and 75% pot on the flop, 40% and 100% on the turn. Ranges, raises and stopping criteria affect the result."),link("../windows/",t("下载与校验","Download and verify"))]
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
<div class="trail"><a href="../">${t("首页", "Home")}</a>　/　<a href="../learn/">${t("学习中心", "Learn")}</a></div>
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
      : `<h2>HU 3-bet · BB vs BTN</h2><div class="board"><span class="s">Q♠</span><span class="h">8♥</span><span class="d">4♦</span></div>
<p>${t("底池","Pot")} 20 bb　${t("有效后手","Effective")} 90 bb</p>
${link("../sandbox/?case=astra",t("打开研究工作台","Open the study"))}
${slug === "quick-start/" ? studyRanges(t) : ""}`
  }</aside>
<ol>${steps.map(([title, ...lines]) => `<li><h2>${title}</h2>${lines.map((line) => (line.startsWith("<code>") ? line : `<p>${line}</p>`)).join("")}</li>`).join("")}</ol>
</div>
<div class="next">${link("../", t("← 返回首页", "← Home"))}${slug === "quick-start/" ? link("../sandbox/?case=astra", t("进入互动牌局", "Open interactive study")) : slug === "performance/" ? link("../study-gpu-benchmark/", t("理解 GPU 首查时间", "Understanding GPU time to first query")) : ""}${setup ? link("../quick-start/", t("牌局入门 →", "Study tutorial →")) : link("../windows/", withdrawn ? t("撤回说明 →", "Withdrawal notice →") : t("安装与校验 →", "Install and verify →"))}</div>
</main>
</body></html>
`;
}
