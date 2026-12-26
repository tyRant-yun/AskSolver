// Frozen benchmark references. Update only with comparable inputs and timing endpoints.
const source =
  "https://github.com/tyRant-yun/AskSolver-Core/blob/1b76258357e59e7d560677fc1330608f7188faec/";
export const benchmarkLinks = [
  source + "benchmarks/flop_save/README.md",
  source + "study/S3-RESULTS.md",
];

export function performanceGuide(t, link) {
  return {
    heading: t(
      "从开始求解到查到策略，要等多久？",
      "How long until the first strategy query?",
    ),
    title: t(
      "AskSolver 性能实测｜CPU 求解、快速保存与 S3 存档精度",
      "AskSolver benchmarks | CPU time, fast saves and S3 accuracy",
    ),
    desc: t(
      "对照两组翻牌任务的求解、保存和重开用时。了解 CPU 与 GPU 选择、独立复核成本，以及 S3 精简、标准和完整档的空间与误差。",
      "Compare two flop solves from job dispatch to the first strategy query. See the CPU save improvements, audit trade-offs and S3 size and accuracy data.",
    ),
    aside: `<h2>${t("CPU 首次查到策略", "CPU time to first query")}</h2>
<p>${t("单加注底池", "Single-raised pot")}</p><code>80.643 s → 11.162 s</code>
<p>3-bet</p><code>15.651 s → 2.401 s</code>
<p>i7-14700HX · 16 GB · S3 Full</p>
<p>${t("单次引擎测量，未计界面时间", "One run per case, excluding UI time")}</p>
${link(benchmarkLinks[0], t("时间对照", "Timing report"))}　${link(benchmarkLinks[1], t("存档对照", "S3 report"))}`,
    steps: [
      [
        t("等得最久的是哪一步？", "Where did the time go?"),
        t(
          "计时从任务派发开始，包括建树、训练、保存和新进程重开，直到读出根节点前 100 手策略。旧流程在单加注底池仅保存就用了 71.994 秒，快速保存缩到 2.749 秒。3-bet 底池的保存时间从 13.871 秒降至 0.661 秒。",
          "Timing starts at job dispatch and covers building the tree, training, saving, then reopening in a fresh process and reading the first 100 hands at the root. Saving alone fell from 71.994 to 2.749 seconds for the single-raised pot and from 13.871 to 0.661 seconds for the 3-bet pot.",
        ),
        t(
          "翻牌完整档采用并行编码，默认省去额外复算和保存后的策略重放。若要核对存下来的策略，在计算前勾选「独立复核存档」，预检会计入额外开销。训练误差和存档误差要分开看。",
          "Full flop archives use parallel encoding. Fast save skips extra evaluation and replay by default. Select 独立复核存档 before solving to check the saved strategy independently. Preflight includes the extra cost. Training error and saved-strategy error measure different things.",
        ),
      ],
      [
        t("哪种局面测出了这些数据？", "What was measured?"),
        t(
          "FLOP-PAIR-02 使用 J♦ T♦ 9♥、无抽水、合成范围，每组 318,852 个节点。目标为半 NashConv 不超过根底池的 0.5%。Windows x64，i7-14700HX，28 个逻辑线程，16 GB 内存。每种配置只测一次，使用 S3 完整档，未计入桌面界面、编译和额外独立复核。",
          "FLOP-PAIR-02 uses synthetic ranges on J♦ T♦ 9♥ with no rake, 318,852 nodes per tree and a half-NashConv target of 0.5% of the root pot. Windows x64, i7-14700HX, 28 logical threads, 16 GB RAM. One run per configuration with S3 Full, excluding desktop UI, compilation and the separate audit.",
        ),
        t(
          "在这两棵树上，CPU 先完成首查。GPU 引擎基准使用 RTX 4060 Laptop 和 S3 直写。v0.3.9 桌面版可直接保存策略，本页没有重新测量该发行包。实际用时随范围、树和硬件变化，尤其不能用这两次测量推算千万节点的速度。",
          "CPU reached the first query sooner on these two trees. The GPU benchmark used an RTX 4060 Laptop and direct S3 writes. The v0.3.9 desktop app can save strategies directly. This benchmark predates that release. Results vary with ranges, tree and hardware, especially on much larger trees.",
        ),
      ],
      [
        t("精简档能节省多少空间？", "How much space does Compact save?"),
        t(
          "另一组独立的格式测试固定同一份 GPU 策略，1,789,786 个物理节点，64 轮 DCFR。S3 精简档 508.57 MiB，标准档 783.53 MiB，完整档 1,580.67 MiB。精简比完整小约 68%。这是同一策略的三种保存方式。",
          "A separate storage test used one frozen GPU strategy after 64 DCFR iterations on 1,789,786 physical nodes. S3 Compact used 508.57 MiB, Standard 783.53 MiB and Full 1,580.67 MiB. Compact used about 68% less space than Full for this strategy.",
        ),
        t(
          "精简档实测最大策略偏差约 0.00681 个百分点，最大逐手 EV 偏差约 0.00098 bb。偏差衡量保存带来的变化，无法说明原策略的收敛程度。其他局面的误差和文件大小需要单独确认。",
          "Compact’s largest observed strategy difference was about 0.00681 percentage points. The maximum per-hand EV difference was about 0.00098 bb. These numbers measure storage error, not solver convergence. Other strategies can produce different errors and file sizes.",
        ),
      ],
      [
        t("自己计算时怎么选？", "What should I choose?"),
        t(
          "第一次研究用 CPU，从少量尺度和默认精简档开始。需要检查接近无差异的两个动作时，可用完整档并启用复核。转牌、河牌直接起算使用无损路径。先预检内存、磁盘和研究库余量。",
          "Start on CPU with a small bet menu and the default Compact mode. When two actions have very similar EV, consider Full and an independent audit. Direct turn and river starts use lossless storage. Check memory, disk space and library capacity before solving.",
        ),
        link("../quick-start/", t("用一手河牌练习", "Try the river tutorial")),
      ],
    ],
  };
}
