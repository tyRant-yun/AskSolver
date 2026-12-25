import { knowledgeSeedV3 } from "./knowledge-v3.ts";
import type {
  TheoryTopic,
  KnowledgeEntry,
} from "../../contracts/research-knowledge.ts";

type Lesson = {
  concept: string;
  check: string;
  limit: string;
  furtherReading?: string;
};
const lessons: Record<TheoryTopic, Lesson> = {
  ev: {
    concept:
      "节点 EV 表示在给定策略下的期望价值，座位 0 和 1 分别代表 OOP、IP。某组合策略的 EV 可用其各动作频率与相应行动 EV 加权核对。",
    check:
      "用 combo.inspect 核对正联合到达、行动席、动作顺序和 actionEv。将某组合固定为某动作的局部损失，近似为原组合 EV 减该动作 EV。",
    limit:
      "node.ev 的两列是两位玩家，不能映射为两个动作。局部损失假定下游策略固定。不要累加沿线不同基准的节点 EV。",
    furtherReading:
      "https://blog.gtowizard.com/what-is-expected-value-in-poker/",
  },
  mixing: {
    concept:
      "精确均衡中，有正到达的决策点上，混合使用的动作对该组合应有相同期望价值。用近似策略解释时优先看价值差距。",
    check:
      "按同一组合的 actionEv 和 strategy 比较。若两个动作价值接近，可以说明改成纯策略在固定对手下代价较小，再检查对手能否适应。",
    limit:
      "有限轮数、低到达、离散尺度与量化都会影响细小频率。全局半 NashConv 不能直接界定单个组合的误差。",
    furtherReading:
      "https://blog.gtowizard.com/the-three-laws-of-indifference/",
  },
  "pot-odds": {
    concept:
      "若跟注封闭行动、无额外费用，当前可争夺底池为 P（已含对手有效下注），还需跟 C，盈亏平衡摊牌权益为 C/(P+C)。平分底池按份额计。",
    check:
      "下注前底池 20 bb，对手下注 10 bb，跟注 10 bb，阈值 10/(20+10+10)=25%。核对未跟注退款与有效筹码。",
    limit: "未来仍有下注时，当前裸权益不能直接决定是否跟注，需看行动 EV。",
  },
  defense: {
    concept:
      "无费用、下注前底池 P、风险 B。在放弃价值为零、被继续就全输的简化诈唬模型下，打平所需弃牌率为 B/(P+B)，相应防守率为 P/(P+B)。",
    check:
      "半池下注的简化零权益诈唬需要三分之一弃牌率。区分对手过牌的价值、下注组合的阻断以及被跟后仍可实现的权益。",
    limit:
      "不能把该防守率当成每个牌面和行动线的 GTO 指令，跟注所需权益是不同的量。",
    furtherReading: "https://blog.gtowizard.com/mdf-alpha/",
  },
  blockers: {
    concept:
      "持有特定花色会排除对手一部分组合。方向取决于被移除的牌原本倾向弃牌、跟注、加注还是诈唬。",
    check:
      "比较同一节点相近手牌不同花色的 EV、权益、对手相容到达和后续跟注分支。抓诈唬时核对是否排除了价值牌并保留潜在诈唬。",
    limit: "阻断价值牌同时也可能阻断诈唬。只凭牌面或单手频率不能确定因果。",
    furtherReading:
      "https://blog.gtowizard.com/understanding-blockers-in-poker/",
  },
  realization: {
    concept:
      "权益是摊牌份额。位置、未来承压和隐含赔率都会影响最终能取得的价值。",
    check:
      "在同一座位与节点核对 EQ、EV、EQR，选择有实际到达的分支，转河牌可进一步查 combo.contributions。",
    limit: "当前范围的 EQ 不能替代面对下注后条件范围的 EQ。EQR 缺失不能当零。",
    furtherReading: "https://blog.gtowizard.com/equity-realization/",
  },
  sizing: {
    concept:
      "下注大小影响所需防守、薄价值牌能否被更弱牌跟注，以及后续底池与有效后手比。范围优势和顶端强牌优势可以分开考察。",
    check:
      "核对下注前底池、到额、双方到达和实际可选尺度，对比强牌、中等摊牌和低权益组合的分布，再用相同输入只改尺度的实验验证。",
    limit:
      "菜单中占比高只说明该树内的行为，无法证明该尺度在连续空间最优。不得未经确认开尺度搜索。",
  },
  reach: {
    concept:
      "节点到达、相容的组合权重和当前策略频率有不同分母。按双方不冲突底牌的联合到达对组合策略加权，可还原行动席范围频率。",
    check:
      "逐步核对动作席，区分开池范围的 30% 与所有起手牌的 30%。核对共同分母中的 4bet、跟注、弃牌之和。",
    limit:
      "不能按正权重组合个数或最大权重归一化，也不能把界面筛选结果当成已改变求解的输入。",
  },
  "node-lock": {
    concept:
      "河牌 aggregate 改变在基准到达下的总体频率。重算后到达可能改变，因此按新到达测得的频率可以与锁定目标不同。",
    check:
      "用 target 与 onReference 比较目标达成情况，另报 achieved 与 reference 的变化。node.compare 的差为 after 减 before。对照根节点和行动菜单需匹配。",
    limit:
      "解除约束重评是评估同一份策略的可偏离性。归因需要同窗零偏差对照。局部重算不能替代全树均衡。",
  },
};
// The original nine teaching notes remain authoritative here. This versioned
// seed is the only source of database content; no runtime hardcoded fallback.
const catalog =
  "https://github.com/tyRant-yun/AskSolver/blob/bfc4ed9/runtime/research/theory.ts";
const guide: Record<TheoryTopic, [string, string, string[], string[]]> = {
  ev: [
    "期望价值 EV",
    "同一模型、同一节点、同一席位，实际有联合到达。",
    ["期望价值", "动作EV", "EV", "value"],
    ["global-error"],
  ],
  mixing: [
    "混合策略与无差异",
    "精确均衡且组合有正到达；近似解须区分正频率与严格纯策略。",
    ["混合", "无差异", "indifference", "mixing"],
    ["mixed-support", "global-error"],
  ],
  "pot-odds": [
    "底池赔率",
    "跟注结束行动、有效筹码和退款已核对，不含额外费用。",
    ["底池赔率", "赔率", "pot odds"],
    ["defense"],
  ],
  defense: [
    "最低防守频率 MDF",
    "单次零权益诈唬、无费用、放弃价值为零；非一般博弈策略指令。",
    ["最低防守", "防守频率", "MDF", "alpha"],
    ["pot-odds"],
  ],
  blockers: [
    "阻断效应",
    "同一牌面、同到达节点，比较相容的实体组合。彩虹翻牌上的口袋对子最多有两张同花色已知牌，余两街最多再来两张该花色，不能形成自己的后门同花。",
    ["阻断", "阻挡", "blocker"],
    ["reach"],
  ],
  realization: [
    "权益实现",
    "同研究、当前节点和相容对手条件范围。",
    ["权益实现", "EQR", "realization"],
    ["ev", "reach"],
  ],
  sizing: [
    "下注尺度与树抽象",
    "核对行动菜单、下注到额、底池、有效筹码及双方范围。",
    ["尺度", "下注大小", "sizing", "抽象"],
    ["off-tree-sizing"],
  ],
  reach: [
    "条件范围与联合到达",
    "固定动作线、底牌相容性和明确分母；区分模型输入与节点条件范围。",
    ["到达", "权重", "reach", "range"],
    ["blockers", "controlled-lock"],
  ],
  "node-lock": [
    "节点锁定与约束均衡",
    "固定同一参考档、根与锁点；比较原权重和已调整的到达条件。",
    ["锁定", "nodelock", "node lock", "受限均衡"],
    ["controlled-lock", "global-error"],
  ],
};

export const knowledgeCatalogVersion = "asksolver-theory/5";
const knowledgeSeedV1: KnowledgeEntry[] = [
  ...Object.entries(lessons).map(([id, lesson]) => {
    const topic = id as TheoryTopic;
    const [title, applicability, keywords, related] = guide[topic];
    return {
      id,
      topic,
      title,
      applicability,
      ...lesson,
      source: {
        url: catalog,
        version:
          topic === "blockers"
            ? "AskSolver original teaching notes, bfc4ed9 + direct BB77 card-count check"
            : "AskSolver original teaching notes, bfc4ed9",
      },
      keywords,
      related,
    };
  }),
  {
    id: "mixed-support",
    topic: "mixing",
    title: "正概率支持集与近纯混合",
    applicability:
      "同一有正到达的信息集，在给定策略与对手策略下比较动作收益；近似解不必严格等EV。",
    concept:
      "一个动作92%而另一动作6%仍是两个正概率动作，属于混合而非纯策略。精确均衡要求支持集中的行动都达到相同的最优期望收益。混合频率不是动作EV排名。 单手的已求出频率是当前模型的参考策略，不代表唯一一组不可剥削频率。",
    check:
      "先核对同一组合、同一动作菜单和各动作概率，再用未取整actionEv比较；固定对手策略的局部损失不能直接外推到重新求解。 如果把92%小注改成100%，需要对改变后的完整范围策略做对手最佳回应或受控重新求解，核对整体可剥削度。",
    limit:
      "低频非零不能称为纯策略；有限精度和归档量化可能影响小概率，不能仅由近等EV辨别成因。 固定后续策略下约0.003734bb的局部EV差不能证明100%小注在对手重新优化后仍不可被剥削。",
    source: {
      url: "https://blog.gtowizard.com/the-three-laws-of-indifference/",
      version: "GTO Wizard, The Three Laws of Indifference",
    },
    keywords: ["混合", "正概率", "纯策略", "indifference", "support", "92%"],
    related: ["mixing", "global-error"],
  },
  {
    id: "global-error",
    topic: "ev",
    title: "全树误差不是单手EV置信区间",
    applicability:
      "同一抽象博弈和评估口径；区分训练估计、物理复验及受限/解除约束重评。",
    concept:
      "CFR迭代按信息集比较各动作与当前策略的反事实价值，累积遗憾并用正遗憾更新策略；在有限双人零和博弈中，总体遗憾控制平均策略的近似均衡质量。该整体保证不自动给每个组合或动作的EV误差或统计置信区间。全局半NashConv也不是因果显著性阈值。",
    check:
      "比较小差距时使用未取整actionEv；核对误差来源、目标是否已达和同一策略的评估方法。需要更可靠差异时做更紧精度、可比输入与重复对照。 要评估频率简化是否安全，应比较完整策略的对手最佳回应与全范围可剥削度，而非单个组合固定策略EV。",
    limit:
      "不能因0.0037bb小于某个全树误差数字就证明差异是噪声；也不能把受限半NashConv直接当作两个锁定条件下EV差的显著性阈值。",
    source: {
      url: "https://papers.nips.cc/paper_files/paper/2007/hash/08d98638c6fcd194a4b1e6992063e944-Abstract.html",
      version: "Zinkevich et al., NeurIPS 2007; AskSolver measurement boundary",
    },
    keywords: [
      "误差界",
      "NashConv",
      "收敛",
      "显著性",
      "置信区间",
      "exploitability",
      "regret",
    ],
    related: ["ev", "mixed-support", "controlled-lock"],
  },
  {
    id: "off-tree-sizing",
    topic: "sizing",
    title: "未建尺度不是可读取的动作",
    applicability: "相同输入范围、行动线、有效筹码、底池、抽水假设与求解质量。",
    concept:
      "动作抽象限制计算的博弈；模型外下注尺度没有这份树的实测动作EV。扩展菜单后，对手和己方策略都可能改变。",
    check:
      "先核实际动作菜单和下注到额/底池单位。要检验未建尺寸，只改变该动作菜单，保持其余输入与质量目标一致，明确授权后求解。",
    limit:
      "不能简单插值得出精确EV或用最近尺度代替真实动作；即使估计也需独立验证。",
    source: {
      url: "https://arxiv.org/abs/1705.02955",
      version: "Brown and Sandholm, 2017, Safe and Nested Subgame Solving",
    },
    keywords: [
      "未建动作",
      "50%",
      "尺度",
      "动作抽象",
      "off-tree",
      "action abstraction",
    ],
    related: ["sizing", "global-error"],
  },
  {
    id: "controlled-lock",
    topic: "node-lock",
    title: "节点锁定中的受控对照与归因",
    applicability:
      "相同观察根、原始参考档和锁点，固定限制类型、解法、轮数和精度目标。",
    concept:
      "原参考到达权重下的目标实现值与新到达权重下的实际频率可以不同。锁定引起的局部受限均衡不是普通无约束GTO。",
    check:
      "在同一原档比较+0pp、+10pp、+15pp等预览，+0pp需同窗重新求解作为零偏差对照；固定其他菜单与两方范围。同时读原权重目标、新权重频率、观察根EV、受限与解除约束后半NashConv。",
    limit:
      "原档直接与重算派生档的差异不可全归因于锁定；不能从EV变化直接推断价值牌/诈唬结构变化；受限误差不是EV差的统计显著性门槛。",
    source: {
      url: "https://github.com/tyRant-yun/AskSolver/blob/bfc4ed9/docs/examples/river-lock.md",
      version: "AskSolver published river-lock study, bfc4ed9",
    },
    keywords: [
      "锁定",
      "零偏差",
      "控制变量",
      "node lock",
      "反事实",
      "reference reach",
    ],
    related: ["node-lock", "reach", "global-error"],
  },
];

// Frozen legacy snapshot: verify against its published pre-migration digest.
// Future versions should extend snapshots, not mutate the original entries.
const knowledgeSeedV2 = knowledgeSeedV1.map((entry) =>
  entry.id === "mixing"
    ? {
        ...entry,
        limit: entry.limit + " 原策略下局部近等EV不保证对手重新优化后仍安全。",
      }
    : entry,
);
// Frozen v3 as it was published, including the inherited reading links.
const publishedV3 = knowledgeSeedV3.map((entry) => {
  const old = knowledgeSeedV2.find((e) => e.id === entry.id);
  return old?.furtherReading
    ? { ...entry, furtherReading: old.furtherReading }
    : entry;
});
// v4 corrects the causal boundary, without changing any of the prior entries
// or their historical citations. Observed archive differences identify no
// particular numerical cause, and a local policy edit is not a new equilibrium.
const publishedV4 = publishedV3.map((entry) => {
  switch (entry.id) {
    case "mixing":
      return {
        ...entry,
        limit:
          "近似训练、数值表示、低到达或其他模型条件可能影响结果；仅凭一次已存策略的行动EV差、迭代轮数、编码和全局误差，无法归因于任何单一因素，也不能证明小差就是噪声。若要确认，需分别改变迭代预算或数值精度，在同输入和评价口径下做受控对照。近似频率并非硬规则。",
      };
    case "mixed-support":
      return {
        ...entry,
        concept:
          "对存档选项的概率大于0即属于该存档支持；完全确定动作是纯策略，接近1仍是混合。存储和显示可能不同，不能仅从观测小概率或小EV差判断原因为数值精度、量化或未收敛。",
        limit:
          entry.limit +
          " 鉴别数值误差或训练残差需要单独对照，不能用观测差代替实验。",
      };
    case "local-policy-change":
      return {
        ...entry,
        keywords: [
          ...entry.keywords,
          "最高EV",
          "100%频率",
          "100% 频率",
          "改成100%",
          "纯过牌",
          "纯下注",
          "纯check",
        ],
        concept:
          entry.concept +
          " 固定入场权重w时，本组合向动作a的未重新归一化贡献为w×p(a)。若仅把此手改为走a的100%，其对a的贡献由w×p增至w（p=1时不变），其他分支该手贡献变为0。它不等于所有牌的范围比例、全局EV或对手再优化结果。",
        check:
          entry.check +
          " 先核当前单手各动作概率；只在同一入场权重和原后续下给出静态方向，不把此手的分支增减解释成整个到达范围强弱变化。",
        limit:
          entry.limit +
          " 纯化可能使对手得到更好的回应，但是否如此、幅度多大需要对所改完整策略做最佳回应或同条件受控评价，不能断定必然。",
      };
    case "global-error":
      return {
        ...entry,
        limit:
          entry.limit +
          " 同一档案记录了差值但不能识别其来源；没有单独对照，不能把局部差归因于FP32、量化或迭代轮数。",
      };
    default:
      return entry;
  }
});

export const historicalKnowledge = [
  {
    version: "asksolver-theory/1",
    contentHash:
      "3b698f6a0238ec7e40642fb6c5887ba02286627e5f5c822d7fe00d869a769ceb",
    entries: knowledgeSeedV1,
  },
  {
    version: "asksolver-theory/2",
    contentHash:
      "e821a30cb40909c5321f01657f555c774c4ba934328b6c608b5c957e0a7e27ef",
    entries: knowledgeSeedV2,
  },
  {
    version: "asksolver-theory/3",
    contentHash:
      "e4f2006b8a8d3941f292235ff04e400c9d5d8a12b74b472a60133b7d9b5f3f96",
    entries: publishedV3,
  },
  {
    version: "asksolver-theory/4",
    contentHash: "8b2be3069b49ac31463df01b65a66f13eef7550ecbe081537ad97f34ba636977",
    entries: publishedV4,
  },
] as const;
// Vintage citations remain content-addressed; only current capability guidance changes.
export const knowledgeSeed = publishedV4.map(entry => {
  const applicability = ({
    "node-lock": "完整受管翻后窗口通过资源预检才可锁定。root 是 path 的前缀；root 以上双方到达不变。允许的下注、加注、出牌与当前参考档一致。",
    "lock-reference-weight": "窗口须完整、受管且通过资源预检。明确锁点、参考权重、约束规则和正联合到达；区分以参考到达衡量的目标与派生到达下的实际频率。",
    "best-response-vs-lock": "response 仅为指定完整窗口内对固定对手的回应。翻牌、转牌、河牌均须通过资源预检；root 之前的到达不再优化，不外推为整局最佳回应。",
  } as Record<string,string>)[entry.id];
  return applicability ? {...entry, applicability} : entry;
});
