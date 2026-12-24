// Independent content extension for the existing guide renderer. Plain, reviewed author copy only.
const product="https://github.com/tyRant-yun/AskSolver/blob/05b2a41641a8cf23d44ea15fe049abd98c8f6d18/";
const core="https://github.com/tyRant-yun/AskSolver-Core/blob/277d4a1d0a33339a4708668a37a45bee253cea53/benchmarks/tts/w4/";
const sources={
 receipt: [product+"site/media/workbench-evidence.json","查看原始组合回执","Inspect the original combo receipt"],
 bb: [product+"docs/examples/bb-77.md","原案例、行动 EV 与建树输入","Original case, action EVs and tree"],
 lock: [product+"docs/examples/river-lock.md","锁定目标、范围与建树参数","Lock targets, ranges and full tree input"],
 w4: [core+"paper.zh-CN.md","对照原论文和实验表","Read the paper and timing table"]
};
const rows=[
  [
    "study-first-query/",
    "证据",
    "Evidence",
    "第一次看河牌解：77 的 98.1% 是谁的频率？",
    "Reading your first river solve: whose 98.1% is it?",
    "AskSolver 河牌读解教程：分清范围、组合与行动 EV",
    "Read a poker solver result: range, combo and action EV | AskSolver",
    "同一河牌上，全范围过牌 59.85%，7♥7♠ 却过牌 98.11%。从公共牌、节点和花色核对读数，而不是把一种频率套给每手牌。",
    "Read a river result where the range checks 59.85% but pocket sevens check 98.11%. Trace each number to its board, node, specific combo and unit.",
    "9♣ 6♠ 2♦ A♣ 3♥ · 22.5 bb",
    "9♣ 6♠ 2♦ A♣ 3♥ · 22.5 bb",
    [
      [
        "先找到同一局面",
        "Match the position",
        "先做一个自己的小解可以走「河牌入门」。下面读的是另一份已公开的解，不是入门题的答案。确认公共牌和底池后，停在这份研究的根节点。这个根是从河牌开始，不足以还原翻牌发生过什么。",
        "For a small solve of your own, start with the river tutorial. The published example here is a different study, not the answer to that tutorial. Match the board and pot, then select the study root. This root starts on the river; it does not establish what happened on the flop."
      ],
      [
        "范围不是手牌",
        "Separate the range from a hand",
        "先看全范围：过牌 59.85%，下注 40.15%。再选 77，具体到 7♥7♠：过牌 98.11%，下注 1.89%。两个频率回答的是不同问题；把第一组当成这手牌的打法就是读错了分母。",
        "The range checks 59.85% and bets 40.15%. Select pocket sevens and isolate 7♥7♠: this combo checks 98.11% and bets 1.89%. The first pair describes the entire acting range, not this hand."
      ],
      [
        "问 AI 时让数据可核对",
        "Ask for a checkable explanation",
        "可以问：『我这手 77 偶尔也下注，是不是说明下和不下差不多？』该组合过牌 EV 为 11.0383 bb，下注为 8.5041 bb，差约 2.5341 bb。这里的低频下注不等于两个动作等价。权益 58.65% 又是另一项指标，不是下注成功率。",
        "Try asking: “If sevens sometimes bet, are checking and betting about equal?” The recorded check EV is 11.0383 bb and the bet EV is 8.5041 bb, a gap of about 2.5341 bb. A rare bet does not imply indifference. The recorded 58.65% equity is not the probability that a bet works."
      ],
      [
        "核对来源",
        "Check the receipt",
        "公开回执来自较早的产品构建，画面回放已有教育存档；没有运行新的模型或求解。CPU 离线查解不需要 API Key；启用自带密钥的在线模型是另一项可选服务，费用由供应商决定。",
        "The receipt comes from an earlier product build and a replay of an educational archive, not a new solve or a live model response. Offline CPU study needs no API key. Connecting your own online model is optional and subject to provider pricing."
      ]
    ],
    "receipt",
    "quick-start/"
  ],
  [
    "study-bb77/",
    "组合",
    "Combo",
    "翻牌拿 77：大注打得少，就一定亏很多吗？",
    "Pocket sevens on the flop: does a rare big bet cost much?",
    "翻牌策略频率与 EV：3-bet 底池的 77｜AskSolver",
    "Poker bet frequency versus EV: pocket sevens in a 3-bet pot | AskSolver",
    "用 Q♠8♥4♦ 上的真实教学存档区分范围、组合和行动价值。7♠7♥ 常下小注，但两种下注的 EV 相差不足 0.004 bb。",
    "Compare two bet sizes on Q♠8♥4♦ in an archived teaching solve. The exact combo favors the small bet, but the two action EVs differ by less than 0.004 bb.",
    "Q♠ 8♥ 4♦ · 22.5 bb · 89 bb behind",
    "Q♠ 8♥ 4♦ · 22.5 bb · 89 bb behind",
    [
      [
        "先问谁在下注",
        "Whose betting frequency?",
        "六人桌弃牌到 BTN，BTN 开到 2.5 bb，BB 加到 11 bb，BTN 跟注；翻后单挑。翻牌根看 BB 的整个范围，75% 池下注占 57.979%，比 25% 池的 40.143% 更常见。教学范围是手工指定的，不代表玩家池。",
        "It folds to the button six-handed. BTN opens to 2.5 bb, BB raises to 11 bb and BTN calls. At the heads-up flop root BB’s full range bets 75% pot at 57.979% and 25% pot at 40.143%. These ranges were hand-picked for the example, not measured from a player pool."
      ],
      [
        "切到具体花色",
        "Select the exact suits",
        "点 77 再选 7♠7♥：小注 92.170%，大注 6.564%，过牌 1.266%。把红桃 7 换为方片 7，小注变为约 77.2%。花色会改变相容的对手组合；仅凭这个频率差还不能断言某个阻断是唯一原因。",
        "Click 77 and select 7♠7♥. It bets small 92.170%, bets big 6.564% and checks 1.266%. Replace the heart with a diamond and small bets drop to about 77.2%. Suits change which opposing combos remain possible; the observed difference alone does not isolate one blocker as its cause."
      ],
      [
        "比较行动 EV，不比较柱高",
        "Subtract the action EVs, not the bar heights",
        "保持后续策略不变，小注 3.965552 bb，大注 3.961818 bb，相差 0.003734 bb。它回答『这一次换尺度，模型里的差距多大』，不回答『我的所有 77 都可以改下大注而不被反制』。",
        "With continuations fixed, the small bet is worth 3.965552 bb and the big bet 3.961818 bb: a difference of 0.003734 bb. That compares this decision under the model. It does not show that moving all your sevens to the big bet would withstand an opponent’s adjustment."
      ],
      [
        "复核而不是照搬",
        "Reproduce before generalizing",
        "原案例是 v0.2.0 CPU；公开参数含双方范围和每街尺度。全树半 NashConv 为底池的 0.0872%，不是这个组合的误差上限。若要判断尺度本身能否移除，需要改变行动树后重算；本案例没有做这个实验。",
        "The original run used the v0.2.0 CPU solver. Its source lists both ranges and each street’s bet menu. Tree-wide half NashConv was 0.0872% of pot, not an error bound for this combo. Removing a size would require a new tree and solve; this example does not test that."
      ]
    ],
    "bb",
    "study-first-query/"
  ],
  [
    "study-river-lock/",
    "节点锁定",
    "Node Lock",
    "对手多弃 10 个百分点，为什么结果不是多弃 10 点？",
    "Why did a ten-point fold lock produce an eight-point change?",
    "河牌 Node Lock：原到达范围与重算后的弃牌率｜AskSolver",
    "River node locking: original reach versus realized folds | AskSolver",
    "用河牌 75% 池下注案例区分原解、锁定目标和派生解。看清对手弃牌约束如何改变自己的下注范围与实际观察频率。",
    "Follow a 75%-pot river bet from the original study to its constrained solution. See why the fold target and the observed fold rate need different weights.",
    "J♠ 7♦ 2♣ 9♥ 4♠ · 20 bb · 80 bb behind",
    "J♠ 7♦ 2♣ 9♥ 4♠ · 20 bb · 80 bb behind",
    [
      [
        "锁的是哪一个决定？",
        "Which decision is locked?",
        "起点轮到 OOP，观察的是他要不要下注。锁点却在 OOP 下 15 bb 之后，此时轮到 IP，底池 35 bb。保留原解，在派生解里调 IP 的弃牌率；不要把两个节点当成同一个样本。",
        "At the river root OOP decides whether to bet. The lock sits one action later: after OOP bets 15 bb, IP acts with 35 bb in the pot. Preserve the baseline and adjust IP’s folds in a derived study. Do not compare the two nodes as if they were the same decision."
      ],
      [
        "先用原权重验收",
        "First check the target on the original weights",
        "输入的是加 10 个百分点，不是乘以 1.10。沿用原先相容组合的权重，弃牌率从 45.433% 到 55.433%，目标达成。",
        "The input is plus ten percentage points, not a multiplication by 1.10. Weight compatible hands as in the original study: folds move from 45.433% to 55.433%, meeting the specified target."
      ],
      [
        "再看新解里会遇到什么",
        "Then measure the spot as it now occurs",
        "OOP 首注由 22.482% 增至 52.012%。下注的牌变了，通过阻断效应，IP 面对下注时各组合的实际权重也变了。分别按各自的到达范围统计，IP 弃牌是 45.433% 对 53.529%，只增 8.096 个百分点。",
        "OOP’s opening bet increases from 22.482% to 52.012%. A different betting range changes which IP combos can face the bet through card removal. Weight each study by its own reach and folds are 45.433% versus 53.529%: up 8.096 percentage points."
      ],
      [
        "结论止于这个反事实",
        "Respect the counterfactual",
        "在此模型，OOP 起点范围 EV 增 0.4559 bb。它是特定约束下的结果，不是对真人对手的预测，也不是无约束 GTO 的收益。公开历史 CPU 案例附完整范围、复现输入和观察根。",
        "OOP gains 0.4559 bb in root range EV in this model. That is a response to a specific constraint, not a prediction about a person or profit under an unconstrained equilibrium. The archived CPU example supplies both ranges, input and observation root."
      ]
    ],
    "lock",
    "study-bb77/"
  ],
  [
    "study-gpu-benchmark/",
    "首查时间",
    "First query",
    "GPU 求解跑了多久：只计迭代，还是算到能读出策略？",
    "How fast was the GPU solve: iterations, or time until a usable result?",
    "三街 GPU 扑克求解基准：如何读 W4 首查时间｜AskSolver",
    "Reading a GPU poker solver benchmark: W4 time to first query | AskSolver",
    "对照两张开发牌上的完整三街实验。读懂半 NashConv、显存峰值和独立复验；不要把单次内核时间当成产品求解速度。",
    "Trace a three-street GPU solve through verification and a real first query on two development boards. Compare endpoints and memory without claiming universal speedups.",
    "RTX 4070 SUPER · 1,150,908 public nodes",
    "RTX 4070 SUPER · 1,150,908 public nodes",
    [
      [
        "先定义完成",
        "Define done before comparing times",
        "W4 用 20 bb 底池、90 bb 后手及 671 × 451 个合成等权组合。同树半 NashConv 不超过根底池的 0.1% 后，还要经 CPU FP64 独立复验，再由新进程重开并读到首个 100 行根策略页。这才是该文的 TTS，不只是 CUDA 内核耗时。",
        "W4 uses a 20 bb pot, 90 bb effective and synthetic ranges of 671 × 451 equally weighted combos. Same-tree half NashConv must reach 0.1% of the root pot or better, followed by independent CPU FP64 verification and a fresh process reading 100 root strategy rows. That is its time to solution, not a CUDA kernel time."
      ],
      [
        "读两张牌，不挑最快的一次",
        "Read both boards, not the fastest run",
        "只改平均策略的时间权重，γ 从 2 到 3。Q♠9♠4♥ 平均 121.36 秒变 106.09 秒，8♥7♦2♣ 平均 75.74 秒变 66.39 秒。每个配置、每张牌计两次完整达标；两张都是开发牌，不是随机抽取的测试集。",
        "Changing only the averaging exponent from γ=2 to 3, mean time fell from 121.36 to 106.09 seconds on Q♠9♠4♥ and from 75.74 to 66.39 on 8♥7♦2♣. Each board/configuration mean uses two qualifying runs. Both boards were used in development, not sampled as an independent test set."
      ],
      [
        "显存峰值有范围",
        "Interpret memory in context",
        "复测的进程本地显存峰值约 4,369 MiB。另有受外部负载干扰的批次触发显存拒绝，不能把拒绝样本当作达标数据，也不能靠这个峰值承诺任意宽范围都能塞进某张卡。",
        "The repeated panel peaked around 4,369 MiB of process-local GPU memory. An earlier batch under outside load included a memory rejection; a rejected run is not a qualifying time. The peak does not imply every wide-range tree fits on a given card."
      ],
      [
        "怎样复查，再决定自己的基线",
        "Inspect the public evidence before setting your own baseline",
        "先看原报告的两组耗时和停止条件，再看公开 JSON 与离线校验器；无需私有范围即可检查公开汇总，但从头复算逐手策略需要原始档。此为 Core 研究，不是 v0.3.4 桌面 GPU 的实测或速度承诺；Windows 上使用 NVIDIA GPU Beta 仍应先做资源预检。",
        "Read the paper’s paired timings and stopping conditions, then its public JSON and offline verifier. You can check published summaries without private ranges; rebuilding per-hand results requires the original archives. This is Core research, not a v0.3.4 desktop GPU timing or service guarantee. Use resource preflight before a Windows NVIDIA GPU Beta solve."
      ]
    ],
    "w4",
    "performance/"
  ]
];
export const studySlugs=rows.map(row=>row[0]);
export function studyGuide(slug,t,link){
 const r=rows.find(row=>row[0]===slug);
 if(!r)return null;
 const [route,zLabel,eLabel,zHeading,eHeading,zTitle,eTitle,zDesc,eDesc,zCard,eCard,sections,source,related]=r;
 const [href,zSource,eSource]=sources[source];
 const evidence=source==="w4"?"<p>"+link(core+"README.md",t("公开数据与离线核验流程","Public data and offline verification"))+"</p>":"";
 const id=["spot","compare","interpret","verify"];
 return {slug:route, heading:t(zHeading,eHeading), title:t(zTitle,eTitle),desc:t(zDesc,eDesc),
 aside:"<h2>"+t(zLabel,eLabel)+"</h2><p>"+t(zCard,eCard)+"</p><p>"+t(zDesc,eDesc)+"</p><p>"+link(href,t(zSource,eSource))+"</p>"+evidence+"<p>"+link("../"+related,t("相关指南","Related guide"))+"</p>",
 steps:sections.map(([a,b,c,d],i)=>['<span id="'+id[i]+'">'+t(a,b)+'</span>',t(c,d)]) };
}
