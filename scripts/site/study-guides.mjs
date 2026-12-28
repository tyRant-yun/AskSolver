// Independent content extension for the existing guide renderer. Plain, reviewed author copy only.
const core="https://github.com/tyRant-yun/AskSolver-Core/blob/277d4a1d0a33339a4708668a37a45bee253cea53/benchmarks/tts/w4/";
const sources={
 w4: [core+"paper.zh-CN.md","对照原论文和实验表","Read the paper and timing table"]
};
const rows=[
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
