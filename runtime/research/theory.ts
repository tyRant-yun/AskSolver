import type { TheoryTopic } from "../../contracts/research.ts";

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
export const theory = (topic: TheoryTopic) => ({
  topic,
  kind: "teaching-reference",
  ...lessons[topic],
});
