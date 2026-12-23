// Change release metadata only after public asset verification.
export const release = {
  tag: "v0.2.2",
  label: "v0.2.2",
  legacyBrand: true,
  skill: "riverline-research-0.2.2.zip",
  date: "2026-12-23",
  source: "7fe94aa",
  platform: "Windows 11 x64",
  file: "Riverline-0.2.2-win-x64.exe",
  bytes: 63784448,
  sha256: "7fde508a8f6115d611c326ad5820ecaf393c24392926b1d738f4afc8c0dff925",
  offline: {
    file: "Riverline-0.2.2-win-x64-offline.exe",
    bytes: 358451712,
    sha256: "500037fd3daa0ec5afe4880c4ff6fd527965a7cd3bad898b1e24edf695b4ddf2",
  },
  manualInstall: false,
  signed: false,
};
export const base = "https://tyrant-yun.github.io/asksolver/";
export const repo = "https://github.com/tyRant-yun/asksolver";

export const agentGuide = repo + "/blob/" + release.tag + "/INSTALL-AGENT.md";
export const skillFile = release.skill;

export function agentSetup(t) {
  const product = release.legacyBrand ? "Riverline v0.2.2（更名前版本）" : "AskSolver";
  const englishProduct = release.legacyBrand ? "Riverline v0.2.2 (before the rename)" : "AskSolver";
  const ask = t(
    "请按 " + agentGuide + " 在这台 Windows 电脑安装并启动 " + product + "和当前 Agent 的研究技能，校验文件，等我亲自开启只读权限后检查连接。",
    "Follow " + agentGuide + " to install " + englishProduct + " and its research skill for this agent on my Windows PC. Verify the files, start the app and wait for me to grant read-only access before testing.",
  );
  return `<section class="agent-setup">
<h3>${t("让自己的 AI 安装", "Ask your AI to install AskSolver")}</h3>
<p>${t("把这句话发给能下载文件、操作本机的 Agent。", "Send this to an agent that can download files and run local programs.")}</p>
<code id="install-prompt">${ask}</code>
<button type="button" id="copy-install" hidden aria-live="polite">${t("复制安装指令", "Copy instructions")}</button>
<div class="links"><a href="${agentGuide}">${t("安装步骤", "Setup guide")}</a><a href="${repo}/releases/download/${release.tag}/${skillFile}">${t("研究 Skill 下载", "Research skill ZIP")}</a></div>
</section>`;
}

// UI captures and study material have an independent lifecycle.
export const showcase = {
  source: "7007e10",
  hero: "hero",
  combo: "combo",
  full: "matrix",
  movie: "river",
  uploadDate: "2026-12-21T23:17:38+08:00",
  poster: "poster",
  duration: 64,
  board: ["Qh", "8h", "5c", "2s", "Jd"],
  pot: 10,
  stack: 30,
  actions: [
    { stake: "3.3", percent: 33, call: "72.8", fold: "27.2", shot: "call33" },
    { stake: "7.5", percent: 75, call: "54.7", fold: "45.3", shot: "call75" },
    {
      stake: "12.5",
      percent: 125,
      call: "41.5",
      fold: "58.5",
      shot: "call125",
    },
  ],
  chapters: [
    [0, "从牌面和范围开始", "Set up the spot"],
    [17, "设置下注尺度，启动求解", "Choose bet sizes and solve"],
    [26, "对照组合频率与行动 EV", "Read frequencies and EV"],
    [36, "换个尺度，看对手怎么跟", "Compare calling ranges"],
    [52, "看权益分布，保存研究", "Compare equity and save"],
  ],
};
// local = development environment only. Set enabled:false to remove a module.
export const features = [
  {
    shot: "plot",
    label: ["双方权益", "Equity"],
    title: ["哪一方的强牌更多？", "Who has more strong hands?"],
    text: [
      "把两边的手牌按权益从低到高排列。沿曲线比较相同位置，看看差距出现在范围的哪一段。",
      "Sort both ranges by equity. Compare the curves at the same percentile to find where one range pulls ahead.",
    ],
  },
  {
    shot: "evplot",
    label: ["EV 分布", "Expected value"],
    title: ["同样的牌力，能赢多少？", "How much is each hand worth?"],
    text: [
      "切到 EV 分布，查看双方各段手牌在当前策略下的期望收益。权益用百分比表示，这里的 EV 用大盲注（bb）表示。",
      "Switch to the EV view to compare expected returns across both ranges. Equity is a percentage. EV here is measured in big blinds.",
    ],
  },
  {
    shot: "group",
    label: ["策略分组", "Hand groups"],
    title: ["哪些手牌打法相近？", "Which hands play alike?"],
    text: [
      "按成牌、听牌或权益区间查看策略。选中一组，再回到矩阵，找出哪些组合更常过牌或下注。",
      "Group hands by made hand, draw or equity band. Select a group to see which combos tend to check or bet.",
    ],
  },
  {
    shot: "report",
    label: ["公共牌报告", "Board report"],
    title: ["换一张转牌，策略怎么变？", "What changes on the turn?"],
    text: [
      "另看入门解库中的 2♣ 3♦ 7♥。翻牌双方过牌后，把同一份解里的 49 张候选转牌排在一起，比较下注频率。",
      "In a separate starter study, both players check the 2♣ 3♦ 7♥ flop. Compare betting frequencies across all 49 possible turns in the same solution.",
    ],
  },
  {
    shot: "left",
    label: ["行动线", "Action history"],
    title: ["回到上一步，换条线走。", "Go back and try another line."],
    text: [
      "把行动线放在顶部或左侧。点选之前的决定，直接进入这份解中另一条已计算的分支。",
      "Keep the action history above the grid or on its left. Select an earlier decision to follow another branch in the same solution.",
    ],
  },
];
export const extras = [
  {
    shot: "studio",
    status: "preview",
    enabled: true,
    title: ["先画范围，再研究翻后", "Build your ranges first"],
    text: [
      "在 Range Studio 拖绘组合、调整权重，沿翻前行动线把两个位置的范围带入翻后研究。",
      "Paint combos and adjust their weights in Range Studio. Follow the preflop action and bring two ranges into a postflop study.",
    ],
  },
  {
    shot: "send",
    status: "local",
    enabled: true,
    title: ["把练习中的疑问带回复盘", "Revisit a practice decision"],
    text: [
      "一手虚拟筹码练习结束后，选中当时犹豫的翻后决定，带入牌面，再为双方设置范围。",
      "After a play-money hand, choose a postflop decision to revisit. Carry the board into a study and set both ranges.",
    ],
  },
];
