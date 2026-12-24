// Change release metadata only after public asset verification.
export const release = {
  tag: "v0.3.3",
  label: "v0.3.3",
  skill: "asksolver-research-0.3.3.zip",
  date: "2026-12-24",
  source: "e759f8b",
  platform: "Windows 11 x64",
  file: "AskSolver-0.3.3-win-x64.exe",
  bytes: 63933440,
  sha256: "30bb5f998c7a1a7fbbc532351f04b7136c9467a7a689105a43116aed8c871bc3",
  offline: {
    file: "AskSolver-0.3.3-win-x64-offline.exe",
    bytes: 358600704,
    sha256: "ffced9d4d6b28db22bdf6129359d7ce27edbe0dff88cb8399e94c1bdb216ec18",
  },
  manualInstall: false,
  signed: false,
};
export const base = "https://tyrant-yun.github.io/AskSolver/";
export const repo = "https://github.com/tyRant-yun/AskSolver";

export const agentGuide = repo + "/blob/" + release.tag + "/INSTALL-AGENT.md";
export const skillFile = release.skill;

export function agentSetup(t) {
  const ask = t(
    "请按 " + agentGuide + " 在这台 Windows 电脑安装并启动 AskSolver 和当前 Agent 的研究技能，校验文件，等我亲自开启只读权限后检查连接。",
    "Follow " + agentGuide + " to install AskSolver and its research skill for this agent on my Windows PC. Verify the files, start the app and wait for me to grant read-only access before testing.",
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
  board: ["Qh", "8h", "5c", "2s", "Jd"],
  pot: 10,
  stack: 30,
  actions: [
    { stake: "3.3", percent: 33, call: "72.8", fold: "27.2" },
    { stake: "7.5", percent: 75, call: "54.7", fold: "45.3" },
    {
      stake: "12.5",
      percent: 125,
      call: "41.5",
      fold: "58.5",
    },
  ],
};
// local = development environment only. Set enabled:false to remove a module.
export const features = [
  {
    label: ["双方权益", "Equity"],
    title: ["哪一方的强牌更多？", "Who has more strong hands?"],
    text: [
      "把两边的手牌按权益从低到高排列。沿曲线比较相同位置，看看差距出现在范围的哪一段。",
      "Sort both ranges by equity. Compare the curves at the same percentile to find where one range pulls ahead.",
    ],
  },
  {
    label: ["EV 分布", "Expected value"],
    title: ["同样的牌力，能赢多少？", "How much is each hand worth?"],
    text: [
      "切到 EV 分布，查看双方各段手牌在当前策略下的期望收益。权益用百分比表示，这里的 EV 用大盲注（bb）表示。",
      "Switch to the EV view to compare expected returns across both ranges. Equity is a percentage. EV here is measured in big blinds.",
    ],
  },
  {
    label: ["策略分组", "Hand groups"],
    title: ["哪些手牌打法相近？", "Which hands play alike?"],
    text: [
      "按成牌、听牌或权益区间查看策略。选中一组，再回到矩阵，找出哪些组合更常过牌或下注。",
      "Group hands by made hand, draw or equity band. Select a group to see which combos tend to check or bet.",
    ],
  },
  {
    label: ["公共牌报告", "Board report"],
    title: ["换一张转牌，策略怎么变？", "What changes on the turn?"],
    text: [
      "另看入门解库中的 2♣ 3♦ 7♥。翻牌双方过牌后，把同一份解里的 49 张候选转牌排在一起，比较下注频率。",
      "In a separate starter study, both players check the 2♣ 3♦ 7♥ flop. Compare betting frequencies across all 49 possible turns in the same solution.",
    ],
  },
  {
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
    status: "preview",
    enabled: true,
    title: ["先画范围，再研究翻后", "Build your ranges first"],
    text: [
      "在 Range Studio 拖绘组合、调整权重，沿翻前行动线把两个位置的范围带入翻后研究。",
      "Paint combos and adjust their weights in Range Studio. Follow the preflop action and bring two ranges into a postflop study.",
    ],
  },
  {
    status: "local",
    enabled: true,
    title: ["把练习中的疑问带回复盘", "Revisit a practice decision"],
    text: [
      "一手虚拟筹码练习结束后，选中当时犹豫的翻后决定，带入牌面，再为双方设置范围。",
      "After a play-money hand, choose a postflop decision to revisit. Carry the board into a study and set both ranges.",
    ],
  },
];
