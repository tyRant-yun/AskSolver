import { knowledgeEntry } from "../../contracts/research-knowledge.ts";

// Domain-reviewed catalogue: no fixture values are used as general principles.
// Source and case IDs are resolved here; only the reviewed public metadata is bundled.
const sources = {
  rules: {
    id: "rules",
    kind: "external-theory",
    url: "https://www.pokerstars.com/poker/games/texas-holdem/",
    version: "Source reviewed 2026-12-24; mutable public edition",
    locator:
      "official rules, Betting rounds / heads-up exception / hand rankings",
    reviewStatus: "public content excerpt/headings verified",
  },
  tda: {
    id: "tda",
    kind: "external-theory",
    url: "https://www.pokertda.com/view-poker-tda-rules/",
    version: "Source reviewed 2026-12-24; mutable public edition",
    locator:
      "official tournament rules, rules 43–50 (not a universal cash table rule)",
    reviewStatus: "public content excerpt/headings verified",
  },
  study: {
    id: "study",
    kind: "external-theory",
    url: "https://help.gtowizard.com/study-mode/",
    version: "Source reviewed 2026-12-24; mutable public edition",
    locator:
      "official product education, Strategy, Range views, Poker Metrics, Compare EV, Blockers",
    reviewStatus: "public content excerpt/headings verified",
  },
  agg: {
    id: "agg",
    kind: "external-theory",
    url: "https://help.gtowizard.com/aggregate-reports-guide/",
    version: "Source reviewed 2026-12-24; mutable public edition",
    locator: "official product education, Flop and Turn reports / filtering",
    reviewStatus: "public content excerpt/headings verified",
  },
  morph: {
    id: "morph",
    kind: "external-theory",
    url: "https://blog.gtowizard.com/range-morphology/",
    version: "Source reviewed 2026-12-24; mutable public edition",
    locator: "public education, linear–polar spectrum and range construction",
    reviewStatus: "public content excerpt/headings verified",
  },
  ev: {
    id: "ev",
    kind: "external-theory",
    url: "https://blog.gtowizard.com/what-is-expected-value-in-poker/",
    version: "Source reviewed 2026-12-24; mutable public edition",
    locator: "public education, expected value concept",
    reviewStatus: "public content excerpt/headings verified",
  },
  mdf: {
    id: "mdf",
    kind: "external-theory",
    url: "https://blog.gtowizard.com/mdf-alpha/",
    version: "Source reviewed 2026-12-24; mutable public edition",
    locator: "public education, MDF and alpha assumptions",
    reviewStatus: "public content excerpt/headings verified",
  },
  block: {
    id: "block",
    kind: "external-theory",
    url: "https://blog.gtowizard.com/understanding-blockers-in-poker/",
    version: "Source reviewed 2026-12-24; mutable public edition",
    locator: "public education, card removal",
    reviewStatus: "public content excerpt/headings verified",
  },
  eqr: {
    id: "eqr",
    kind: "external-theory",
    url: "https://blog.gtowizard.com/equity-realization/",
    version: "Source reviewed 2026-12-24; mutable public edition",
    locator: "public education, situation-dependent equity realization",
    reviewStatus: "public content excerpt/headings verified",
  },
  nash: {
    id: "nash",
    kind: "external-theory",
    url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC1063129/",
    version: "Nash 1950, PNAS 36(1), DOI 10.1073/pnas.36.1.48",
    locator:
      "primary research, Nash 1950 equilibrium definition; DOI/record verified",
    reviewStatus: "DOI/PNAS indexed full-text record; no PDF formula verified",
  },
  cfr: {
    id: "cfr",
    kind: "external-theory",
    url: "https://papers.nips.cc/paper_files/paper/2007/hash/08d98638c6fcd194a4b1e6992063e944-Abstract.html",
    version: "Zinkevich et al., NeurIPS 2007",
    locator:
      "primary research, Zinkevich et al. 2007 abstract; average-strategy details corroborated by original opponent-modeling paper §2",
    reviewStatus: "public abstract verified",
  },
  safe: {
    id: "safe",
    kind: "external-theory",
    url: "https://arxiv.org/abs/1705.02955",
    version: "Brown and Sandholm 2017, arXiv:1705.02955",
    locator:
      "primary research, Brown and Sandholm 2017 abstract, subgame solving and off-tree actions",
    reviewStatus: "public abstract verified",
  },
  opp: {
    id: "opp",
    kind: "external-theory",
    url: "https://www.cs.cmu.edu/~sandholm/opponentModeling.aamas11.pdf",
    version: "Ganzfried and Sandholm, AAMAS 2011 (limit poker)",
    locator:
      "primary research, Ganzfried and Sandholm 2011 §§1-2 (limit poker experiments)",
    reviewStatus: "public content excerpt/headings verified",
  },
  nist: {
    id: "nist",
    kind: "external-theory",
    url: "https://www.itl.nist.gov/div898/handbook/prc/section2/prc241.htm",
    version: "Source reviewed 2026-12-24; mutable public edition",
    locator: "NIST statistical handbook, confidence intervals for proportion",
    reviewStatus: "public content excerpt/headings verified",
  },
  indiff: {
    id: "indiff",
    kind: "external-theory",
    url: "https://blog.gtowizard.com/the-three-laws-of-indifference/",
    version: "Source reviewed 2026-12-24; mutable public edition",
    locator: "public education, indifference and interpretation",
    reviewStatus: "public content excerpt/headings verified",
  },
  rnr: {
    id: "rnr",
    kind: "external-theory",
    url: "https://poker.cs.ualberta.ca/publications/johanson.msc.pdf#page=78",
    version: "Source reviewed 2026-12-24; mutable public edition",
    locator: "primary research thesis, Ch.5 restricted Nash response",
    reviewStatus: "public content excerpt/headings verified",
  },
  pio: {
    id: "pio",
    kind: "external-theory",
    url: "https://piosolver.com/docs/viewer/node_locking/",
    version: "Source reviewed 2026-12-24; mutable public edition",
    locator: "official solver manual, General / Change strategy and Lock range",
    reviewStatus: "public content excerpt/headings verified",
  },
  build: {
    id: "build",
    kind: "external-theory",
    url: "https://help.gtowizard.com/custom-solving-faq/",
    version: "Source reviewed 2026-12-24; mutable public edition",
    locator:
      "official support, Dynamic vs Fixed sizing; vendor description only",
    reviewStatus: "public content excerpt/headings verified",
  },
  turn: {
    id: "turn",
    kind: "external-theory",
    url: "https://blog.gtowizard.com/how-to-analyze-turn-textures-in-poker/",
    version: "Source reviewed 2026-12-24; mutable public edition",
    locator: "public education, change in board texture; tendencies not rules",
    reviewStatus: "public content excerpt/headings verified",
  },
  train: {
    id: "train",
    kind: "external-theory",
    url: "https://help.gtowizard.com/training-ideas/",
    version: "Source reviewed 2026-12-24; mutable public edition",
    locator:
      "official product education, The Data Scientist and training drills",
    reviewStatus: "public content excerpt/headings verified",
  },
  ask: {
    id: "ask",
    kind: "product-contract",
    url: "https://github.com/tyRant-yun/AskSolver/blob/8580e95d0a3dcb52df5648c673c539606e4f203a/docs/research-agent.md",
    version: "Pinned repository 8580e95d0a3dcb52df5648c673c539606e4f203a",
    locator: "product source, CLI/MCP tool contracts and local evidence",
    reviewStatus: "pinned repository document read",
  },
  bb77: {
    id: "bb77",
    kind: "historical-case",
    url: "https://github.com/tyRant-yun/AskSolver/blob/2dfb1fab76e13f41f29ea8266655a37fc261b3ed/docs/examples/bb-77.md",
    version: "Pinned repository 2dfb1fab76e13f41f29ea8266655a37fc261b3ed",
    locator: "public product fixture, documented reproduction (not rerun)",
    reviewStatus: "pinned repository document read",
  },
  riv: {
    id: "riv",
    kind: "historical-case",
    url: "https://github.com/tyRant-yun/AskSolver/blob/2dfb1fab76e13f41f29ea8266655a37fc261b3ed/docs/examples/river-lock.md",
    version: "Pinned repository 2dfb1fab76e13f41f29ea8266655a37fc261b3ed",
    locator: "public product fixture, documented comparison (not rerun)",
    reviewStatus: "pinned repository document read",
  },
  "river-equity": {
    id: "river-equity",
    kind: "historical-case",
    url: "https://github.com/tyRant-yun/AskSolver/blob/0e5e8e64712c4b260546690dfd2cd3cbd822b209/site/media/workbench-evidence.json",
    version: "Pinned repository 0e5e8e64712c4b260546690dfd2cd3cbd822b209",
    locator:
      "historical production-route combo receipt, product cf4683e9438d802b6d577439ce119e728cc279db; EQ/EV, no EQR/contributions/unlocked quality",
    reviewStatus: "independent review pinned receipt, not rerun",
  },
  spiel: {
    id: "spiel",
    kind: "external-theory",
    url: "https://github.com/google-deepmind/open_spiel/blob/master/open_spiel/python/algorithms/exploitability.py",
    version: "Source reviewed 2026-12-24; mutable public edition",
    locator:
      "OpenSpiel NashConv implementation and unilateral best-response definition; repository master, not a fixed commit",
    reviewStatus: "independent review recommended reference",
  },
  "bayes-bluff": {
    id: "bayes-bluff",
    kind: "external-theory",
    url: "https://arxiv.org/abs/1207.1411",
    version: "Southey et al., arXiv:1207.1411",
    locator:
      "Bayes' Bluff: Opponent Modelling in Poker, probabilistic opponent reasoning",
    reviewStatus: "independent review recommended reference",
  },
} as const;
const cases = {
  "bb77-root": {
    id: "bb77-root",
    registrySourceId: "bb77",
    sourceId: "bb77",
    status: "published-summary-not-new-live",
    limits:
      "Historical CPU study; hand-selected ranges, exact physical audit reported. Only listed summary values are public evidence; no raw archive or live trace.",
  },
  "river-original": {
    id: "river-original",
    registrySourceId: "river-lock",
    sourceId: "riv",
    status: "published-summary-not-new-live",
    limits:
      "Historical original and constrained derivative; no same-window zero-delta control or unlocked balance for a new opponent.",
  },
  "river-locked-node": {
    id: "river-locked-node",
    registrySourceId: "river-lock",
    sourceId: "riv",
    status: "published-summary-not-new-live",
    limits:
      "Historical original and constrained derivative; no same-window zero-delta control or unlocked balance for a new opponent.",
  },
  "river-derived": {
    id: "river-derived",
    registrySourceId: "river-lock",
    sourceId: "riv",
    status: "published-summary-not-new-live",
    limits:
      "Historical original and constrained derivative; no same-window zero-delta control or unlocked balance for a new opponent.",
  },
  "equity-river": {
    id: "equity-river",
    registrySourceId: "river-equity",
    sourceId: "river-equity",
    status: "historical-combo-receipt-not-new-live",
    limits:
      "Existing historical educational Node Lock archive, produced by combo inspection through production route; not a fresh solve, no EQR or EV contribution breakdown, no unlocked quality.",
  },
} as const;
const entries = [
  {
    id: "table-scope",
    topic: "reach",
    title: "牌局与模型范围",
    concept:
      "标准德州可用0、1或2张底牌与公共牌组成最佳五张；多人桌弃到两人和原生单挑不是同一翻前场景。当前研究边界为双人翻后、用户明确的范围与筹码效用。",
    applicability: "标准52张NLHE，明确存活人数、现金或筹码目标、抽水与死钱。",
    check:
      "先用用户给出的行动和牌面识别情景，range.preview 验证范围，solve.preview 核对是否可建；不要凭空补局面。",
    limit:
      "多人翻后、奖金效用(ICM)、未知被弃牌的 bunching 未在本双人模型中自动处理。",
    keywords: ["HU", "单挑", "6-max", "多人桌", "NLHE", "摊牌", "hand-ranking"],
    related: ["actor-order", "game-utility"],
    details: {
      chapter: "A",
      titleEn: "Table and game scope",
      counterexample:
        "牌面 A♠K♠Q♠J♠T♠ 时双方都用公共牌组成同花顺；不能按底牌大小分胜负。",
      requires: [],
      sourceIds: ["rules", "ask"],
      caseRefs: [],
      pendingCaseRefs: [],
    },
  },
  {
    id: "actor-order",
    topic: "reach",
    title: "行动顺序与位置",
    concept:
      "IP/OOP由剩余玩家的实际翻后行动顺序决定，翻前最后主动加注者与当前街行为角色是不同标签，不预设固定攻防动作。",
    applicability: "知道桌型、位置、存活玩家和街道；规则或特殊动作需明确。",
    check:
      "node.locate/node.inspect 核对行动席及完整前序动作；新研究由输入确认位置，不把 OOP 强制过牌。",
    limit: "位置不是某一动作的强制策略；不能把 SB 恒等于 IP。",
    keywords: [
      "先行动",
      "翻后位置",
      "进攻方",
      "翻前最后加注者",
      "IP",
      "OOP",
      "SB",
      "BB",
      "BTN",
      "攻防方",
      "initiative",
    ],
    related: ["pot-stack-spr", "range-source"],
    details: {
      chapter: "A",
      titleEn: "Action order and position",
      counterexample:
        "原生HU中SB=BTN、翻前先行动、翻后最后行动；六人桌BB 3bet BTN call，BB翻后先行动却是翻前主动方。",
      requires: ["table-scope"],
      sourceIds: ["rules", "ask", "bb77"],
      caseRefs: ["bb77-root"],
      pendingCaseRefs: [],
    },
  },
  {
    id: "pot-stack-spr",
    topic: "sizing",
    title: "底池、有效后手与 SPR",
    concept:
      "节点底池按已投入筹码和死钱计算；有效后手为两个仍能对赌的可匹配剩余筹码；街起 SPR=effective/P。",
    applicability: "先明确节点和筹码口径，无未处理退款；后手不是起始总筹码。",
    check:
      "node.inspect 读取actor/potBb/actions，不直接返回stackBb。由用户确认、已授权job.get原计划或可信元信息取后手；缺失则未知。solve.preview 校验新输入，比较SPR固定街起点。",
    limit: "面对下注时的即时 pot 与下注前 pot 不同；SPR 不是强制全下规则。",
    keywords: ["底池", "有效筹码", "后手", "stack-to-pot ratio", "SPR"],
    related: ["action-menu-units", "sizing"],
    details: {
      chapter: "A",
      titleEn: "Pot, effective stack and SPR",
      counterexample:
        "教学示例：双方起始100bb，各投入10bb，另有1bb死钱，P=21bb、剩余90bb，SPR≈4.286；不能写成100/21。",
      requires: ["table-scope", "actor-order"],
      sourceIds: ["rules", "ask", "bb77"],
      caseRefs: ["bb77-root"],
      pendingCaseRefs: [],
    },
  },
  {
    id: "action-menu-units",
    topic: "sizing",
    title: "合法动作、下注额与加注到额",
    concept:
      "BB可能指大盲席位/玩家；bb是筹码单位，100cbb=1bb。下注百分比需明确参照底池，bet-to/raise-to是街内总投入额，call标签不含金额，必须按街已投入和待跟额核对。树菜单是合法动作的建模子集。",
    applicability: "核对街内投入、待跟金额、最小加注、有效筹码和产品下注单位。",
    check:
      "node.inspect 核对actor、potBb、actions、金额单位。动作下标0起，chance边使用实体牌码，终局停止；node.locate仅用于路由/身份。solve.preview验证候选；不能由call字符串推断其金额。",
    limit:
      "短额全下是否重开及正式比赛规则以该场规则为准；不得自行想象不存在的菜单。 按TDA比赛规则，短额全下重开及NL/PL不限制实际加注次数与求解树的菜单/次数限制不同，比赛条款不能无条件推广现金桌。",
    keywords: [
      "bet-to",
      "raise-to",
      "call cost",
      "下注尺度",
      "加注额",
      "bb",
      "cbb",
      "all-in",
    ],
    related: ["off-tree-sizing", "percent-denominator"],
    details: {
      chapter: "A",
      titleEn: "Legal action menu and units",
      counterexample:
        "下注前20bb、下注10bb，若面对下注需跟10bb；加注到30bb是在已投入0时总付30bb，不是追加30bb再跟10bb。",
      requires: ["pot-stack-spr"],
      sourceIds: ["tda", "ask", "bb77"],
      caseRefs: ["bb77-root"],
      pendingCaseRefs: [],
    },
  },
  {
    id: "game-utility",
    topic: "ev",
    title: "收益口径与博弈效用",
    concept:
      "效用是终局价值按共同约定的基线表示；无抽水两人筹码总收益为常数。固定形势比较可平移基线，但不同节点原值不能随意累计。",
    applicability: "固定根节点、抽水与筹码收益模型；不把筹码 EV 直接译为奖金。",
    check:
      "node.inspect、node.compare 查席位与EV口径；同一个观察根做 after-before。",
    limit:
      "抽水随行动变化时筹码和可能不恒定；零和均衡定理需满足相应模型。 扣除双方常量基线的合计须等于常数和且无可变费用，才得到零和；显示bb与中心化bb不同。",
    keywords: ["零和", "constant-sum", "rake", "抽水", "chipEV", "沉没成本"],
    related: ["ev", "nash-best-response"],
    details: {
      chapter: "A",
      titleEn: "Payoff convention and utility",
      counterexample:
        "若20bb根底池、无后续投入与费用，一方根值9bb另一方11bb；相加20不是计算错误，扣各自基线可变为零和。",
      requires: ["pot-stack-spr"],
      sourceIds: ["nash", "ask", "riv"],
      caseRefs: ["river-original"],
      pendingCaseRefs: [],
    },
  },
  {
    id: "combo-mass",
    topic: "reach",
    title: "牌类、实体组合和带权质量",
    concept:
      "52张牌无序两张有1326种；169起手牌类中对子6、同花4、非同花12；权重乘实际合法组合后求质量。",
    applicability:
      "权重范围0..1，排除公共牌；同时计算双人概率时再排除对手牌冲突。",
    check:
      "range.preview 查看合法/带权组合数；combo.inspect 查看实体花色，勿只读格子个数。",
    limit: "正权重个数、带权质量与范围概率的分母不同。",
    keywords: ["169", "1326", "combo", "s/o", "组合数", "带权组合"],
    related: ["range-source", "reach"],
    details: {
      chapter: "B",
      titleEn: "Hand classes, combos and weighted mass",
      counterexample:
        "AA六组每组100%=6质量；AKo十二组每组50%也=6质量；两个单格面积相同不代表满权重组合数相同。",
      requires: ["table-scope"],
      sourceIds: ["rules", "study", "bb77"],
      caseRefs: ["bb77-root"],
      pendingCaseRefs: [],
    },
  },
  {
    id: "range-source",
    topic: "reach",
    title: "范围来源与预设假设",
    concept:
      "根范围可来自指定组合、行动链权重、外部解或教学预设；必须保留来源、场景、归一化与裁切方式。",
    applicability:
      "桌型、位置、尺度、筹码、行动历史一致；预设不是观测到的对手。",
    check:
      "range.preview 核对输入，展示权重、去除公共牌后质量和预设假设；若需要改变由用户确认再计划。",
    limit:
      "不复制付费范围数据；若输入只是一组估计，不标精确GTO或真实人口模型。",
    keywords: [
      "翻前范围",
      "open",
      "call 3bet",
      "preset",
      "range provenance",
      "RFI",
    ],
    related: ["line-update", "reach"],
    details: {
      chapter: "B",
      titleEn: "Range provenance and preset assumptions",
      counterexample:
        "50% open 后 20% call 的某组合，若20%是面对3bet条件概率，其到达权重是10%，并非仍20%。",
      requires: ["actor-order", "combo-mass"],
      sourceIds: ["ask", "study", "bb77"],
      caseRefs: ["bb77-root"],
      pendingCaseRefs: [],
    },
  },
  {
    id: "reach",
    topic: "reach",
    title: "条件范围与联合到达",
    concept:
      "节点 jointMass(h)=own reach(h)×opponentMass(h)，相容机会口径以档案为准；范围行动频率=Σ jointMass(h)σ(a|h)/Σ jointMass(h)。",
    applicability: "同研究、固定节点与行动席，自身reach与联合reach明确区分。",
    check:
      "node.inspect、range.report(classes及jointMass/node)与combo.inspect读同节点行动、组合权重；absoluteReach以study-root为基准，sourceLineReach可另有源基准，与单手概率不同。相容权重缺失就标不可核。",
    limit:
      "Σ联合相容质量=0则N/A，即使自身合法范围仍有正权重；矩阵高度、单手概率与全范围到达分母不等。",
    keywords: ["reach", "到达率", "range weights", "条件范围", "到达质量"],
    related: ["line-update", "range-aggregation"],
    details: {
      chapter: "B",
      titleEn: "Conditional ranges and joint reach",
      counterexample:
        "两组合联合权重0.8、0.2，下注概率1、0，范围下注率80%，不是50%。",
      requires: ["combo-mass", "range-source"],
      sourceIds: ["ask", "study"],
      caseRefs: [],
      pendingCaseRefs: ["paired-line-same-pot"],
    },
  },
  {
    id: "line-update",
    topic: "reach",
    title: "行动线条件化",
    concept:
      "同一玩家沿路径的未归一化自身权重逐次乘该组合选中动作的条件概率；对手动作通过对手权重及相容性影响联合条件范围。",
    applicability:
      "已知根权重、策略、 chance 节点和公共牌；若该历史零到达不可直接条件化。",
    check:
      "node.locate 确认路径，逐节点用 combo.inspect、range.report 核校；区分发牌、玩家决策与过滤。",
    limit:
      "对手条件范围影响后验，不能直接假设独立牌面概率；分母为零时记未定义。",
    keywords: [
      "对手跟注",
      "对手继续",
      "自身到达",
      "自身权重",
      "Bayes",
      "行动线",
      "条件概率",
      "range update",
      "到达转移",
    ],
    related: ["blockers", "runout-transition"],
    details: {
      chapter: "B",
      titleEn: "Action-line conditioning",
      counterexample:
        "组合根权重0.5，连续两次自身动作概率0.4、0.2，后自身权重0.04；对手跟注改变其自身权重及我的opponentMass，不乘进我的自身reach。",
      requires: ["reach"],
      sourceIds: ["opp", "ask"],
      caseRefs: [],
      pendingCaseRefs: ["paired-line-same-pot"],
    },
  },
  {
    id: "blockers",
    topic: "blockers",
    title: "移除效应与花色差异",
    concept:
      "已知牌排除含同牌的对手实体组合；选择动作时须判断被移除部分是继续、弃牌、价值还是诈唬。",
    applicability: "同节点、合法实体组合、条件权重和对手行动菜单。",
    check:
      "combo.inspect 比较两个近邻花色的策略/行动EV/权益；用相容组合质量和后续动作分布证实机制，缺失则标假设。",
    limit: "阻断好牌也可能同时阻断弱牌，方向不能仅凭牌名断言。",
    keywords: ["blocker", "unblocker", "阻断", "阻挡", "花色差异", "后门听牌"],
    related: ["showdown-equity", "value-bluff-role"],
    details: {
      chapter: "B",
      titleEn: "Card removal and blockers",
      counterexample:
        "彩虹翻牌+口袋对子任一花色最多两张，余两街也不能成五张同花；阻断别人的同花潜力不等于自己能后门听花。",
      requires: ["combo-mass", "reach"],
      sourceIds: ["block", "study", "bb77"],
      caseRefs: ["bb77-root"],
      pendingCaseRefs: [],
    },
  },
  {
    id: "range-morphology",
    topic: "reach",
    title: "线性、极化、凝缩与合并范围",
    concept:
      "形态描述范围相对强弱与功能的分布：线性由一端往下选，极化偏两端，凝缩集中中段，合并覆盖不同强度。 capped/uncapped描述顶端受限与否，随牌面和线路变化；与窄/线性/极化不是同义。",
    applicability: "强弱需注明参照场景、对手及动作；不是固定牌名排行榜。",
    check:
      "range.preview 查看编辑权重，range.report 检查节点范围质量；若需判别诈唬，结合EV和对手回应。",
    limit:
      "极化范围不是简单把最差手牌加入；阻断、可实现性和备选动作均可能影响候选。",
    keywords: [
      "linear",
      "polarized",
      "condensed",
      "merged",
      "线性",
      "极化",
      "受限范围",
    ],
    related: ["value-bluff-role", "advantage-distribution"],
    details: {
      chapter: "B",
      titleEn: "Range morphology",
      counterexample:
        "同样10%质量，两组范围可能一组偏顶端，另一组含少量可诈唬弱牌，翻后分布不同；百分位不决定形态。",
      requires: ["combo-mass", "range-source"],
      sourceIds: ["morph", "study"],
      caseRefs: [],
      pendingCaseRefs: [],
    },
  },
  {
    id: "range-aggregation",
    topic: "reach",
    title: "范围聚合与筛选分母",
    concept:
      "条件范围频率=Σ联合质量×动作概率 / Σ所选相同联合质量；先算分子分母再聚合。筛选、显示高度不改变底层策略。",
    applicability: "同节点、席位、未取整权重；明确全范围还是筛选子集。",
    check:
      "range.report只回classes、jointMass和node，不是所有原rows或任意筛选；精细花色/对手相容后续通过combo.inspect实证。比较筛选用各自匹配分母并标识；缺失则机制假设。",
    limit:
      "Σ联合相容质量为0→N/A，即使自身有合法正权重也可能无相容对手；不同牌类/牌面不能默认等权。",
    keywords: [
      "range frequency",
      "归一化",
      "绝对高度",
      "策略分组",
      "聚合",
      "分母",
    ],
    related: ["percent-denominator", "runout-transition"],
    details: {
      chapter: "B",
      titleEn: "Range aggregation and filters",
      counterexample: "一组权重1.5频率80%，另一组0.5频率20%，全组65%而非50%。",
      requires: ["reach"],
      sourceIds: ["study", "agg", "bb77"],
      caseRefs: ["bb77-root"],
      pendingCaseRefs: ["paired-line-same-pot"],
    },
  },
  {
    id: "showdown-equity",
    topic: "realization",
    title: "摊牌权益与合法出张",
    concept:
      "权益是按合法出张与相容对手条件范围加权的摊牌底池份额；两人平局计1/2。它并不包括未来弃牌和下注。",
    applicability: "确定牌面、对手范围、双方相容底牌及发牌分布；权益口径一致。",
    check:
      "combo.inspect 查 EQ；combo.contributions 仅适用于支持档、有正联合到达的转/河牌行动席组合，分项EV已按到达及策略加权，求和核对totalEv；showdown包括所有摊牌而非赢牌。不能把裸EQ、纯动作EV与贡献分项混用，缺失不补0。",
    limit:
      "明牌固定双方底牌的出张数与未知对手范围的加权出张不同；听牌非必然赢。",
    keywords: ["EQ", "equity", "胜率", "平局", "outs", "听牌"],
    related: ["pot-odds", "realization"],
    details: {
      chapter: "C",
      titleEn: "Showdown equity and legal runouts",
      counterexample: "10种等概率终局中赢4、平2、输4，则权益50%而非40%。",
      requires: ["combo-mass", "blockers"],
      sourceIds: ["study", "rules", "river-equity"],
      caseRefs: ["equity-river"],
      pendingCaseRefs: ["conditional-runout-contribution"],
    },
  },
  {
    id: "pot-odds",
    topic: "pot-odds",
    title: "底池赔率与封闭跟注",
    concept:
      "当前可争夺底池 P 已含对手有效下注、还要跟 C，若行动封闭、无额外费用，跟注相对于弃牌需份额 C/(P+C)。",
    applicability: "封闭跟注、有效金额、未跟注退款正确；弃牌的增量EV=0。",
    check:
      "node.inspect 核对 pot/action size；combo.inspect 的EQ与行动EV分开比较。",
    limit: "不是面对任何下注都需要的裸权益；含抽水要改支付模型。",
    keywords: ["pot odds", "赔率", "breakeven equity", "盈亏平衡", "call"],
    related: ["defense", "ev"],
    details: {
      chapter: "C",
      titleEn: "Pot odds and closing action",
      counterexample:
        "下注前20，对手下10，P=30、C=10，阈值25%。若付费再打下一街，不能直接用25%决定。",
      requires: ["pot-stack-spr", "showdown-equity"],
      sourceIds: ["mdf", "ev"],
      caseRefs: [],
      pendingCaseRefs: [],
    },
  },
  {
    id: "defense",
    topic: "defense",
    title: "最低防守与零权益诈唬阈值",
    concept:
      "单次纯诈唬被继续就损失B、对手弃牌即赢下注前底池P、弃权相对价值0，则打平弃牌率B/(P+B)，相应继续率P/(P+B)。 该二分回应的继续可以包含跟注和加注，仅在零权益被继续即损失下注、放弃价值0的条件成立。",
    applicability: "单次二分回应，纯零权益诈唬、同分母、无费用且放弃价值0。",
    check:
      "node.inspect 查菜单；range.report 聚合fold/continue；先判断抽象是否适用。",
    limit: "不是每个局面都须守MDF；阻断、未来EV、其他动作价值改变结果。",
    keywords: ["MDF", "alpha", "最低防守频率", "诈唬阈值", "防守率"],
    related: ["value-bluff-role", "mixing"],
    details: {
      chapter: "C",
      titleEn: "Minimum defense frequency and alpha",
      counterexample:
        "半池诈唬阈值1/3；底池20下注10的关闭行动跟注权益25%，不是防守率2/3。",
      requires: ["pot-odds"],
      sourceIds: ["mdf"],
      caseRefs: [],
      pendingCaseRefs: [],
    },
  },
  {
    id: "ev",
    topic: "ev",
    title: "期望价值与行动价值",
    concept:
      "对固定对象的概率加权收益；固定当前节点与其余策略，组合 EV 等于各动作EV按该组合概率加权。",
    applicability: "同席、同节点、同收益基准，组合联合到达正；动作顺序校验。",
    check:
      "combo.inspect 查 actionEv/strategy；node.inspect 的两席位EV不要映射为动作；node.compare 看相同根差。",
    limit: "此静态差不是重新求解结果；不能累加不同节点EV或先四舍五入再作判断。",
    keywords: ["EV", "action EV", "期望价值", "行动EV", "局部损失"],
    related: ["mixing", "global-error"],
    details: {
      chapter: "C",
      titleEn: "Expected value and action value",
      counterexample:
        "动作A EV=2bb、B=1bb，频率0.25/0.75，则原EV=1.25bb，改A的固定策略增益0.75bb。",
      requires: ["game-utility", "reach"],
      sourceIds: ["ev", "ask", "bb77", "river-equity"],
      caseRefs: ["bb77-root", "equity-river"],
      pendingCaseRefs: [],
    },
  },
  {
    id: "realization",
    topic: "realization",
    title: "权益实现与位置",
    concept:
      "权益描述摊牌分成，EV还包括下注、弃牌和未来筹码变化；EQR 比较实际价值与指定的裸权益基准。 常见教学式 EQR=EV/(EQ×P)，仅当EV基线、P与EQ口径匹配且分母为正。",
    applicability:
      "同席、同节点、同现金效用及相容范围；明确EQR具体计算口径，基准EQ为0时不可直接作比。",
    check: "combo.inspect 的 EQ、EV 和可用EQR字段；必要时沿合法分支读贡献。",
    limit:
      "展示缺失EQR非0；不能假定各平台EV基线相同，尤其面对下注节点。 面对下注或不同效用时不能直接套式；缺失字段不填0，推算的EQR不称产品实测。",
    keywords: [
      "同样权益",
      "权益但EV",
      "权益相同",
      "权益基准",
      "EQR",
      "equity realization",
      "兑现",
      "隐含赔率",
      "反向隐含赔率",
    ],
    related: ["runout-transition", "street-plan"],
    details: {
      chapter: "C",
      titleEn: "Equity realization and position",
      counterexample:
        "同为40%EQ，两手面临不同后续投入或弃牌可能产生不同EV；不能从EQ同值推导EQR同值。",
      requires: ["showdown-equity", "ev"],
      sourceIds: ["eqr", "study", "river-equity"],
      caseRefs: ["equity-river"],
      pendingCaseRefs: ["conditional-runout-contribution"],
    },
  },
  {
    id: "percent-denominator",
    topic: "ev",
    title: "百分比、百分点及单位",
    concept:
      "比例需要分母。40%到50%是增加10个百分点、相对增长25%。下注30%是金额相对约定底池的比例，不是发生概率。",
    applicability:
      "同时注明概率、相对变化、质量百分比或筹码金额，以及参照节点/根。",
    check:
      "实验预览按锁定类型读单位与参考权重；node.compare 保留 before/after、差和分母。",
    limit: "单位转化只换表示，不能改变权重或直接填写未经确认的约束。",
    keywords: ["pp", "百分点", "相对增长", "percent", "%pot", "cbb"],
    related: ["lock-reference-weight", "defense"],
    details: {
      chapter: "C",
      titleEn: "Percentage, percentage point and units",
      counterexample: "若40%加10%，可能为44%或50%；用户不明确则先确认语义。",
      requires: ["action-menu-units", "range-aggregation"],
      sourceIds: ["ask", "riv"],
      caseRefs: ["river-original", "river-locked-node"],
      pendingCaseRefs: [],
    },
  },
  {
    id: "info-set",
    topic: "mixing",
    title: "信息集与隐藏状态",
    concept:
      "可见相同公共历史和相同自身私有信息的隐藏状态必须共享一个决策分布，不能因实际对手底牌不同而选择不同动作。",
    applicability: "有限扩展形式博弈、信息边界清楚；对局中不知对手底牌。",
    check:
      "node.inspect 给公共决策点，再 combo.inspect 给自身实体组合；不要根据摊牌后看到的底牌重写当时策略。",
    limit:
      "节点不是完整信息集，一项公开节点包含多个自身组合；对手手牌观察不完整。",
    keywords: [
      "information set",
      "imperfect information",
      "私有牌",
      "信息集",
      "public node",
    ],
    related: ["nash-best-response", "cfr-average"],
    details: {
      chapter: "D",
      titleEn: "Information set and hidden states",
      counterexample:
        "自己持同一组合且公共历史一致，即使对手后来亮出两种不同手牌，原决策不能分别初始化为针对已知手牌的两个策略。",
      requires: ["table-scope", "reach"],
      sourceIds: ["opp"],
      caseRefs: [],
      pendingCaseRefs: [],
    },
  },
  {
    id: "nash-best-response",
    topic: "ev",
    title: "纳什均衡与最佳回应",
    concept:
      "纳什策略组中任一方在他方策略固定时不因单方整体偏离而改进期望效用；双人有限零和完美回忆模型中均衡给出该模型价值与最坏情形保障。",
    applicability:
      "同一博弈、策略集合、收益和抽象；严格保障须满足模型与求解精度前提。",
    check:
      "查研究档质量指标及实际BR能力；解释模型约束，没有独立BR结果就不声称验证不可剥削。",
    limit:
      "现实对手失误、菜单外动作、误设范围和非零和情况不能直接套双人零和保证。",
    keywords: ["Nash", "GTO", "BR", "最佳响应", "均衡", "exploitability"],
    related: ["local-policy-change", "abstract-game"],
    details: {
      chapter: "D",
      titleEn: "Nash equilibrium and best response",
      counterexample:
        "石头剪刀布对均匀对手任意纯策略静态EV相同，但选择固定石头会被对手纸克制；静态无差异不代表该策略本身稳健。",
      requires: ["info-set", "ev"],
      sourceIds: ["nash", "opp"],
      caseRefs: [],
      pendingCaseRefs: [],
    },
  },
  {
    id: "mixing",
    topic: "mixing",
    title: "混合策略与无差异",
    concept:
      "精确均衡、正到达信息集上，可自由选择的正概率支持内动作共享同最优EV；无差异限制价值，不唯一决定概率。锁定强制动作不套该结论。",
    applicability:
      "同一组合、同后续与精确均衡或明确近似条件；动作可自由选择，非强制锁定。",
    check:
      "combo.inspect 读取档案存储/解码的策略和actionEv字段，核对编码、动作、到达和精度；固定策略近等EV不证明对手重新优化后安全。",
    limit: "有限轮数与量化会使动作价值不同；不把近似频率解释成硬规则。",
    keywords: ["mixing", "无差异", "混合", "纯策略"],
    related: ["mixed-support", "local-policy-change"],
    details: {
      chapter: "D",
      titleEn: "Mixed strategy and indifference",
      counterexample:
        "均匀对手下两动作EV都1不意味着任意改概率都会保持均衡；需要对手的最佳回应检验。",
      requires: ["nash-best-response"],
      sourceIds: ["indiff", "opp", "bb77"],
      caseRefs: ["bb77-root"],
      pendingCaseRefs: [],
    },
  },
  {
    id: "mixed-support",
    topic: "mixing",
    title: "正概率支持集与近纯策略",
    concept:
      "对选项的概率大于0即属于支持；完全确定动作是纯策略，接近1仍是混合。数值精度和量化可能影响观测到的很小项。",
    applicability:
      "有正联合到达、档案明确编码和数值精度。UI舍入零非原字段零；存储零也不证明量化前概率零。",
    check:
      "combo.inspect 查档案存储/解码后的 strategy/actionEv，确认编码及精度；不要称其量化前raw，不能以UI舍入判严格0。若改为纯策略，固定后续及对手的局部EV差不证明安全；对完整范围策略做对手最佳回应或受控重算，核对全局可剥削度。",
    limit:
      "不能把具体教学例中的频率推广到任何同牌名手牌；低频非零仍为混合；无正到达的任意策略分布不解释成实战选择。当前参考频率不是唯一不可被剥削频率。",
    keywords: ["support", "pure", "近纯", "支持集", "频率"],
    related: ["global-error", "local-policy-change"],
    details: {
      chapter: "D",
      titleEn: "Positive support and near-pure strategy",
      counterexample:
        "三动作概率0.92、0.06、0.02，最大项并非纯策略；0.0004显示为0.0%也不等于真实零。",
      requires: ["mixing"],
      sourceIds: ["indiff", "opp", "bb77"],
      caseRefs: ["bb77-root"],
      pendingCaseRefs: [],
    },
  },
  {
    id: "cfr-average",
    topic: "mixing",
    title: "反事实遗憾与平均策略",
    concept:
      "标准CFR反事实价值按对手和机会到达加权，排除本方到达；信息集累积反事实遗憾并更新策略；标准平均行为策略按各迭代本方到达加权，不是算术平均。有限双人零和完美回忆博弈在相应自对弈条件下平均策略近似均衡由总体遗憾控制。",
    applicability:
      "明确实际求解器变体、所读策略是平均或当前、训练目标和评估指标。",
    check:
      "读研究档质量/版本；若算法轨迹不可取不猜本次100轮策略如何变化，也不把单次策略与平均混为一谈。",
    limit:
      "变体迭代权重/折扣/剪枝须有实际实现证明；不把局部近等EV差归于某个误差源，也非单手误差或固定轮数达标证明。",
    keywords: ["CFR", "DCFR", "regret", "反事实遗憾", "平均策略", "iteration"],
    related: ["global-error", "abstract-game"],
    details: {
      chapter: "D",
      titleEn: "CFR and average strategy",
      counterexample:
        "某次迭代一动作100%并不妨碍全部加权迭代平均为50%；50%本身也不说明已收敛。",
      requires: ["info-set", "nash-best-response"],
      sourceIds: ["cfr", "opp"],
      caseRefs: [],
      pendingCaseRefs: [],
    },
  },
  {
    id: "global-error",
    topic: "ev",
    title: "全局可剥削度与数值误差",
    concept:
      "NashConv=Σ_i[u_i(BR_i(σ_-i),σ_-i)−u_i(σ)]，每次仅改变该席、其他策略固定。双人零和/常数和常用其一半，评价已建全树或局部窗口。",
    applicability:
      "同一完整博弈、同一目标与评价口径，区分训练估计、正式审计与受限/解除约束。",
    check:
      "核对评价根底池P_root_bb：%pot=100×halfNashConv_bb/P_root_bb=halfNashConv_cbb/P_root_bb，不以任意当前节点底池换算。区分物理审计、训练估计和未知质量、是否达标、受限/解除约束口径；小差使用存储/解码精度及同质量对照。",
    limit:
      "全局半NashConv不是单手误差界、置信区间或显著性阈值，不能把未达标称已收敛；已建树或窗口的质量不代表完整合法动作空间。",
    keywords: ["NashConv", "half-NashConv", "误差界", "精度", "收敛", "显著性"],
    related: ["local-policy-change", "controlled-lock"],
    details: {
      chapter: "D",
      titleEn: "Global exploitability versus local error",
      counterexample:
        "全树质量指标0.1%pot并不能证明某手两个动作差0.01bb是数值噪声或真实优势。",
      requires: ["nash-best-response", "cfr-average", "percent-denominator"],
      sourceIds: ["cfr", "opp", "spiel", "bb77", "riv"],
      caseRefs: ["bb77-root", "river-derived"],
      pendingCaseRefs: [],
    },
  },
  {
    id: "local-policy-change",
    topic: "mixing",
    title: "简化频率与全局稳健性",
    concept:
      "固定原后续和对手时，改某组合行动分布的局部期望差可由旧行动EV计算；对手适应或其余策略重优化后，必须重新评价完整策略。",
    applicability:
      "同一信息集、联合到达正、行动EV及旧/新频率，对方策略固定或另有新评估。",
    check:
      "combo.inspect 做静态计算；若产品无固定整套策略BR能力，明确未知、建议同输入的验证方案，先预览再授权。",
    limit: "不要以某个频率92%自动推荐纯化，不宣称唯一安全频率或全局不被针对。",
    keywords: ["频率简化", "近等EV", "纯化", "最佳回应", "policy change"],
    related: ["controlled-lock", "best-response-vs-lock"],
    details: {
      chapter: "D",
      titleEn: "Local policy change and global robustness",
      counterexample:
        "若A、B都EV=1，改A的旧对手EV不变；但对手在新策略下可能得到更强最佳回应。",
      requires: ["mixing", "global-error"],
      sourceIds: ["indiff", "opp", "bb77"],
      caseRefs: ["bb77-root"],
      pendingCaseRefs: ["zero-lock-control"],
    },
  },
  {
    id: "abstract-game",
    topic: "sizing",
    title: "动作抽象与模型外推",
    concept:
      "求解器在定义的菜单、范围、概率和终局价值上求策略；缩减合法选项、简化叶价值都改变模型，精确解不自动变为原完整连续游戏的精确解。",
    applicability: "固定树版本、模型范围及输入，区别模型定义和实现优化。",
    check:
      "solve.preview 检查树与质量目标；比较研究档配置，仅改一项菜单或建模假设，不能把未出现动作当已求解。",
    limit: "独立重解某子树不自动保留全树保障；无误差验证不宣传近似与精确等价。",
    keywords: [
      "abstract game",
      "action abstraction",
      "离散尺度",
      "树裁剪",
      "leaf value",
    ],
    related: ["off-tree-sizing", "sensitivity-grid"],
    details: {
      chapter: "D",
      titleEn: "Action abstraction and model boundaries",
      counterexample:
        "删去某下注规模后 Solver 的低遗憾只说明剩下菜单上的近似均衡，而未删树上的收益可能不同。",
      requires: ["nash-best-response", "global-error"],
      sourceIds: ["safe", "build"],
      caseRefs: [],
      pendingCaseRefs: [],
    },
  },
  {
    id: "sizing",
    topic: "sizing",
    title: "下注尺度的策略机制",
    concept:
      "大小影响当前风险、对方继续代价、后续几何底池、价值和诈唬的构成。尺度选择取决于整个范围与其他可行动作，而不是单手绝对强度。",
    applicability:
      "同一节点、菜单、底池与有效筹码；从双方条件范围出发，不先断言牌面规则。",
    check:
      "node.inspect 查菜单与整体频率；combo.inspect 和 range.report 比较中强弱组合在各尺度上的EV与质量；保持其他条件不变才做新菜单实验。",
    limit: "高频或高EV只适用于该抽象菜单；不能由当前解推出连续空间最优。",
    keywords: ["sizing", "下注大小", "小注", "大注", "overbet", "thin value"],
    related: ["advantage-distribution", "off-tree-sizing"],
    details: {
      chapter: "E",
      titleEn: "Bet-sizing mechanisms",
      counterexample:
        "极强手希望把底池变大，但若更弱牌只跟小注，大注收益未必更高；这是待验证机制，不是必然答案。",
      requires: ["pot-odds", "ev", "range-morphology"],
      sourceIds: ["study", "build", "bb77"],
      caseRefs: ["bb77-root"],
      pendingCaseRefs: [],
    },
  },
  {
    id: "off-tree-sizing",
    topic: "sizing",
    title: "未建尺度与重新建模",
    concept:
      "没有出现在实际菜单中的动作没有现成实测行动EV；加进菜单后对手与己方均可能重新调整。",
    applicability: "新研究仅改变待比较菜单，并记录其余配置及求解质量。",
    check:
      "node.inspect 确认实际菜单缺此动作；solve.preview 评估新菜单成本，明确授权后提交。分别 node.inspect、combo.inspect 核验两研究的牌面、路径、位置、底池、后手（可信计划或未知）、范围、单位、质量、共同动作。只有 node.compare 的身份、路径、菜单完全兼容时调用；否则保留独立取证的同条件跨模型比较，不能冒充同档局部EV。",
    limit:
      "插值可作为明确假设，未经验证不是事实；只改变一个菜单与全树菜单同时修改应分开。",
    keywords: [
      "未建",
      "树外尺度",
      "未提供尺度",
      "额外尺寸",
      "off-tree",
      "未建动作",
      "action abstraction",
      "连续尺度",
      "重算",
    ],
    related: ["sensitivity-grid", "global-error"],
    details: {
      chapter: "E",
      titleEn: "Off-tree sizes and re-solving",
      counterexample:
        "已有25%和75%的EV不能直接线性插值得出50%的EV：对手可能因金额改变而改变继续策略。",
      requires: ["sizing", "abstract-game"],
      sourceIds: ["safe", "build", "bb77"],
      caseRefs: ["bb77-root"],
      pendingCaseRefs: [],
    },
  },
  {
    id: "advantage-distribution",
    topic: "sizing",
    title: "范围优势与顶端强牌优势",
    concept:
      "范围平均EQ描述加权摊牌分份，顶端优势描述一方最强组合的质量与分布；两者可分离。",
    applicability: "同一公共节点、双方合法条件范围与共同权益计算口径。",
    check:
      "range.report 对比双方分布，combo.inspect 检查顶端与中段；用各自可实现价值讨论策略；不支持分位统计时说明。",
    limit:
      "优势不是单独必定主导某尺度的因果证据；必须检查对手继续、当前菜单与跨街结构。 接近100%权益不自动定义为坚果。",
    keywords: [
      "range advantage",
      "nut advantage",
      "权益分布",
      "坚果优势",
      "牌面",
    ],
    related: ["sizing", "value-bluff-role"],
    details: {
      chapter: "E",
      titleEn: "Range advantage and nut distribution",
      counterexample:
        "A范围均匀50%EQ；B的一部分接近0、另一部分接近100也可均值50%；相同均值不等于相同坚果密度。",
      requires: ["range-morphology", "showdown-equity"],
      sourceIds: ["morph", "agg"],
      caseRefs: [],
      pendingCaseRefs: ["conditional-runout-contribution"],
    },
  },
  {
    id: "value-bluff-role",
    topic: "defense",
    title: "价值、诈唬与行为功能",
    concept:
      "动作角色按与对手继续或弃牌的关系理解：价值依赖较弱牌继续，诈唬依赖较强牌弃掉；半诈唬可在被继续时通过未来权益取得价值。",
    applicability:
      "相同节点、对手行动分布与备选动作价值；标签随街道与尺度变化。",
    check:
      "按对手回应的强弱、组合质量和阻断分类比较 combo.inspect，range.report，必要时提出有对照的实验；无数据写假设。",
    limit:
      "价值/诈唬不是互斥牌类的永久标签；一个动作可能同时取薄价值和否定权益。",
    keywords: [
      "value",
      "bluff",
      "semi-bluff",
      "thin value",
      "bluff catcher",
      "薄价值",
      "抓诈",
    ],
    related: ["range-morphology", "sizing"],
    details: {
      chapter: "E",
      titleEn: "Value, bluff and functional hand roles",
      counterexample:
        "一手中等摊牌价值下注后弱牌全弃、强牌全跟，不能仅因为它是当前成牌就叫价值下注。",
      requires: ["blockers", "ev", "defense"],
      sourceIds: ["mdf", "morph"],
      caseRefs: [],
      pendingCaseRefs: ["conditional-runout-contribution"],
    },
  },
  {
    id: "runout-transition",
    topic: "realization",
    title: "公共牌转移与跨街分布",
    concept:
      "后续牌改变可行底牌、权益分布和菜单；比较不同出张须在同一前序行动线重新条件化并按合法发牌质量加权。",
    applicability:
      "同一合法前缀、双方实际条件范围，完整或明确部分覆盖的后续牌。",
    check:
      "node.inspect 确认紧邻 chance 节点，再 chance.report 读取范围加权出张。已知同一英雄h且双人无额外已知死牌时，合法c的英雄条件概率 = 紧邻发牌子节点 opponentMass(h) / 发牌节点 opponentMass(h) / (52−当前公共牌数−4)，翻牌45、转牌44；英雄持有c时为0，前质量为0则未定义。不能跨行动；完整枚举核对概率和为1及同口径加权EV。",
    limit:
      "缺失、压缩未恢复与零值不同；部分牌面报告不能冒充完整分布。 chance.report 是范围加权，不等于指定英雄的条件出张；相应 opponentMass 缺失则不声称重建已验证。",
    keywords: [
      "发牌概率",
      "合法牌",
      "下一张",
      "runout",
      "turn texture",
      "river",
      "公告牌报告",
      "公共牌报告",
      "出张",
    ],
    related: ["realization", "street-plan"],
    details: {
      chapter: "E",
      titleEn: "Runout transitions and cross-street distribution",
      counterexample:
        "A♠已在自己手中时该出张概率为0；即使两个出张同属某牌类，也不能不检查权重直接平均。",
      requires: ["line-update", "showdown-equity"],
      sourceIds: ["agg", "turn"],
      caseRefs: [],
      pendingCaseRefs: ["conditional-runout-contribution"],
    },
  },
  {
    id: "street-plan",
    topic: "realization",
    title: "跨街计划与未来风险",
    concept:
      "当前动作 EV 已含给定未来策略持续博弈的价值；跨街计划需看当前后手、各出张与双方后续可采取的行为。",
    applicability:
      "未来行动菜单与价值估计明确；读相同路径和主体；若存档截断要标明求解状态。",
    check:
      "先 node.inspect，再 node.locate 确认物理路径；若为chance，用 chance.report 并在同一英雄下核对紧邻发牌前后 opponentMass，支持档的正到达转/河行动席可用 combo.contributions 核对分项之和totalEv。贡献已加权，不能当条件纯动作EV。",
    limit:
      "未来价值模型不是确切河牌树；只有求解或可靠的对应证据能支持定量结论。 缺少后手、条件出张或贡献字段时不声称可定量拆解。",
    keywords: [
      "barrel",
      "后续街",
      "geometric sizing",
      "保护",
      "check-back",
      "计划",
    ],
    related: ["abstract-game", "sensitivity-grid"],
    details: {
      chapter: "E",
      titleEn: "Multi-street planning and risk",
      counterexample:
        "翻牌一张强牌的当前大注可因转牌经常改变坚果分布而有代价；不能只用当前裸权益推断三街最优。",
      requires: ["runout-transition", "realization", "sizing"],
      sourceIds: ["safe", "turn"],
      caseRefs: [],
      pendingCaseRefs: ["conditional-runout-contribution"],
    },
  },
  {
    id: "observed-opportunities",
    topic: "node-lock",
    title: "观察次数与行动机会",
    concept:
      "某动作频率的分母是符合条件并能采取该动作的有效机会；分子是其中观测动作，样本还须注明行动情境。",
    applicability:
      "观察来源、时间、位置、街道、尺寸、筛选条件明确；记录n与k，不用缺失补零。",
    check:
      "暂无专门观察库读取合同；只使用用户提供的聚合数据，核对单位与机会定义；不把 solver range.report 当真实观测。",
    limit: "观察量不同于理论频率、条件性的 showdown 统计与人口数据。",
    keywords: [
      "机会",
      "有效机会",
      "行动机会",
      "观察次数",
      "sample n",
      "opportunity",
      "fold-to-bet",
      "次数",
      "观察",
      "分母",
    ],
    related: ["missing-showdown", "rate-uncertainty"],
    details: {
      chapter: "F",
      titleEn: "Opportunities and observed frequencies",
      counterexample:
        "看过100手，其中10次符合面对该下注的条件，6次弃牌，观测频率6/10而不是6/100。",
      requires: ["table-scope", "percent-denominator"],
      sourceIds: ["opp", "nist"],
      caseRefs: [],
      pendingCaseRefs: ["opponent-observation-fixture"],
    },
  },
  {
    id: "missing-showdown",
    topic: "node-lock",
    title: "非摊牌信息与选择偏差",
    concept:
      "只在摊牌时看到对手部分底牌；摊牌样本由前序双方决策筛选，通常不能代表所有持牌或所有下注。",
    applicability: "区分所有可观察公开动作与实际亮牌；不推断未亮牌事实。",
    check:
      "将手牌记录标观测或未知；对公开动作机会计算分母，研究档假设另存。当前没有直接读取或重建真实对手牌的工具。",
    limit: "不能以平均样本数量弥补系统性选择偏差；用户假设仅用于反事实。",
    keywords: [
      "missing-not-at-random",
      "showdown",
      "selection bias",
      "摊牌偏差",
      "隐藏状态",
    ],
    related: ["profile-hypotheses", "segment-stability"],
    details: {
      chapter: "F",
      titleEn: "Missing showdown and selection bias",
      counterexample:
        "某对手只在强牌拿到摊牌，亮牌中强牌100%不证明其前面从不以弱牌下注。",
      requires: ["observed-opportunities", "info-set"],
      sourceIds: ["opp"],
      caseRefs: [],
      pendingCaseRefs: ["opponent-observation-fixture"],
    },
  },
  {
    id: "rate-uncertainty",
    topic: "node-lock",
    title: "动作频率估计与小样本",
    concept:
      "在独立、同分布且条件稳定的二项机会模型下，可用 Wilson 等区间表达比例估计不确定性；样本极少时点估计尤其不稳。",
    applicability:
      "记录k/n，明确是否有重复同一对手、时间漂移或情境混合；区间不是个人下一动作概率。",
    check:
      "手算或统计函数计算区间，原始观测与模型假设分开；目前 solver 查询不能产生此区间。",
    limit:
      "独立性及稳定性不满足时不直接声称覆盖率；置信区间不能修复采样偏差，也不等于全局求解精度。 样本区间不是个人下一次动作概率。",
    keywords: [
      "Wilson",
      "confidence interval",
      "sample size",
      "置信区间",
      "小样本",
      "不确定性",
    ],
    related: ["missing-showdown", "segment-stability"],
    details: {
      chapter: "F",
      titleEn: "Observed rate uncertainty",
      counterexample:
        "4/4弃牌，95% Wilson 区间约[0.51,1]；不能据此断言真实长期弃牌100%。",
      requires: ["observed-opportunities"],
      sourceIds: ["nist"],
      caseRefs: [],
      pendingCaseRefs: ["opponent-observation-fixture"],
    },
  },
  {
    id: "profile-hypotheses",
    topic: "node-lock",
    title: "对手模型作为可检验假设",
    concept:
      "把公开行为与同情境基准差异写成假设，不做确定性人格判断；使用备选解释避免把真实变化归因于单一技能缺陷。",
    applicability:
      "同类型动作机会、足够可靠的基准、样本来源明确；基准自身受抽象和输入范围限制。",
    check:
      "先对照用户给观察与 solver 相同情境的节点；用 capabilities.get 列出的约束预览操作验证约束可行性，不擅自改真实观察。",
    limit:
      "不可从摊牌或少数手给确定长期分类；模型不是事实，解除假设后反应未必稳健。 贝叶斯更新应明确先验、观察似然与后验；k/n不能唯一反演全手牌范围。Ganzfried和Sandholm的观察实验是limit poker，不无条件推广NLHE。",
    keywords: [
      "opponent modeling",
      "overfold",
      "underbluff",
      "过弃",
      "假设",
      "对手类型",
    ],
    related: ["sensitivity-grid", "segment-stability"],
    details: {
      chapter: "F",
      titleEn: "Opponent profile hypotheses",
      counterexample:
        "60%弃牌可能来自策略过弃，亦可能来自不同下注尺度或更弱的进入范围；只有对照相同节点才能减少混杂。",
      requires: ["missing-showdown", "rate-uncertainty", "nash-best-response"],
      sourceIds: ["opp", "rnr", "bayes-bluff"],
      caseRefs: [],
      pendingCaseRefs: ["opponent-observation-fixture"],
    },
  },
  {
    id: "segment-stability",
    topic: "node-lock",
    title: "样本分层与策略漂移",
    concept:
      "总体频率可能随筹码、位置、牌面、尺寸或人群混合改变，也可能同一对手随时间适应。对照前先按研究问题分层。",
    applicability:
      "保存时间与场景分母；分层后仍需满足可靠样本；不得把筛选后n未记录。",
    check:
      "对用户提供的时间/条件统计分组，核对同节点基准；没有同质样本时保持不确定并提出补证据。",
    limit: "分层不足不证明因果，过度分层会损失统计力；策略可能漂移。",
    keywords: ["stratification", "nonstationarity", "混杂", "样本分层", "漂移"],
    related: ["profile-hypotheses", "sensitivity-grid"],
    details: {
      chapter: "F",
      titleEn: "Segmentation and strategy drift",
      counterexample:
        "小注5/20弃牌，大注16/20弃牌，总21/40=52.5%；另一时期只因大注占比更高总体频率也会升高。",
      requires: ["observed-opportunities", "rate-uncertainty"],
      sourceIds: ["opp", "nist"],
      caseRefs: [],
      pendingCaseRefs: ["opponent-observation-fixture"],
    },
  },
  {
    id: "node-lock",
    topic: "node-lock",
    title: "节点锁定与约束策略",
    concept:
      "锁定可限定某节点某组合、动作或总频率；再求解时策略只在未锁定的可行集合内调整，结果是所设约束博弈的策略。",
    applicability:
      "当前产品仅支持受管理且可用的河牌窗口；root为包含path的前缀、root以上到达固定。锁定座位、路径、对象、参考档与约束单位明确。",
    check:
      "查 capabilities.get 与 node.inspect.lockReference.policy；exact省略referencePolicy，decoded须用户明确接受量化参考，unsupported/缺失只读。constraint.preview 核对目标、成本、frozenAncestors；aggregate仅equilibrium。批准后提交。原档处的窗口节点与其派生根[]比较。",
    limit:
      "若仅静态编辑不重算不属于受限均衡；不能把锁定后局部优化称完整无约束GTO。",
    keywords: ["nodelock", "lock", "节点锁定", "受限均衡", "约束"],
    related: [
      "controlled-lock",
      "lock-reference-weight",
      "best-response-vs-lock",
    ],
    details: {
      chapter: "G",
      titleEn: "Node lock and constrained strategies",
      counterexample:
        "把某节点指定组合行动固定，只改变原模型约束；它不会证明对手现实中必然这样打。",
      requires: ["nash-best-response", "percent-denominator"],
      sourceIds: ["pio", "ask", "riv"],
      caseRefs: ["river-original", "river-locked-node", "river-derived"],
      pendingCaseRefs: [],
    },
  },
  {
    id: "controlled-lock",
    topic: "node-lock",
    title: "零偏差对照与因果归因",
    concept:
      "约束实验比较应包含相同重算条件的零偏差基准，避免把求解器收敛、初始化与保存差异全部归于约束。",
    applicability:
      "固定同一参考策略、窗口、双方范围、动作菜单、规则、frozenAncestors、编码、算法、轮数、预算及精度目标，记录实际达成和实际精度。",
    check:
      "分别准备同窗+0pp和待测约束，预览并经授权提交。每一派生根[]分别与同一原窗口节点调用 node.compare，再对两个after相减；不能直接比较兄弟派生档。无同窗零偏差则标缺失。",
    limit:
      "同窗+0pp仍可能包含约束和重算漂移，不是无锁解、原档或现实因果基准；没有零偏差不能将原档与锁定档的全部EV差归因于锁定。",
    keywords: [
      "零偏差对照",
      "同窗重算",
      "重算漂移",
      "zero delta",
      "control",
      "+0pp",
      "零偏差",
      "控制变量",
      "归因",
    ],
    related: ["lock-reference-weight", "sensitivity-grid"],
    details: {
      chapter: "G",
      titleEn: "Controlled node-lock experiment",
      counterexample:
        "原档EV10，+0pp重算9.9，+10pp重算10.3，则同窗增量0.4bb而原档简单差仅0.3bb。",
      requires: ["node-lock", "global-error", "local-policy-change"],
      sourceIds: ["pio", "ask", "riv"],
      caseRefs: ["river-original", "river-locked-node", "river-derived"],
      pendingCaseRefs: ["zero-lock-control"],
    },
  },
  {
    id: "lock-reference-weight",
    topic: "node-lock",
    title: "参考权重、目标与实际频率",
    concept:
      "总频率约束可能以原档联合到达为分母。重算改变双方到达后，以新权重统计的频率可不同于原权重上的目标。",
    applicability:
      "当前可用受管理河牌窗口，根须为包含锁点path的前缀，窗口以上到达固定；锁类型、参考权重和正联合到达明确。",
    check:
      "node.inspect 核对lockReference.policy；exact省略referencePolicy，decoded须获明确接受，unsupported/缺失只读。constraint.preview 检查成本、frozenAncestors；aggregate仅equilibrium。reference/target/onReference/achieved 从 job.result.quality.solution.targets 或支持档quality读取。对照同一原窗口节点与派生根[]、检查原权重实际达成和新权重变化。",
    limit: "差异不是必然约束失败，也不能以原权重目标冒充新档实测。",
    keywords: [
      "新权重",
      "原权重",
      "锁定目标",
      "目标频率",
      "reference reach",
      "onReference",
      "target",
      "achieved",
      "锁定权重",
      "总频率",
    ],
    related: ["controlled-lock", "best-response-vs-lock"],
    details: {
      chapter: "G",
      titleEn: "Reference-weighted lock target and achieved frequency",
      counterexample:
        "基准两组合权重各0.5，第一组永远弃牌第二组从不弃牌，原权重弃牌50%；新权重0.7/0.3，策略没变但实际弃牌70%。",
      requires: ["node-lock", "range-aggregation", "percent-denominator"],
      sourceIds: ["ask", "pio", "riv"],
      caseRefs: ["river-locked-node", "river-derived"],
      pendingCaseRefs: [],
    },
  },
  {
    id: "best-response-vs-lock",
    topic: "node-lock",
    title: "最佳回应、局部约束与稳健性",
    concept:
      "对固定整套对手策略求己方最优是最佳回应；部分节点锁定其余双方还能优化是受限均衡。若对手假设错误，针对性策略可能变得易于被其他对手利用。",
    applicability:
      "当前产品的response仅为受管理河牌窗口内固定策略的回应，窗口root以上到达固定。明确锁点、参考编码、双方优化权利及评价范围。",
    check:
      "核对 node.inspect.lockReference.policy；exact省略referencePolicy，decoded须获明确接受，unsupported/缺失只读。constraint.preview 核对frozenAncestors、成本和模式；aggregate仅equilibrium。解锁re-evaluation是同一派生策略的重评，不是重解、原档质量或全局BR。",
    limit: "稳健回应与均衡安全性需要专门算法或评价；没有检验不宣称RNR已实现。",
    keywords: [
      "best response",
      "BR",
      "constrained equilibrium",
      "受限均衡",
      "解除约束",
      "robustness",
    ],
    related: ["sensitivity-grid", "profile-hypotheses"],
    details: {
      chapter: "G",
      titleEn: "Best response versus constrained equilibrium",
      counterexample:
        "只固定河牌一次弃牌比例并非固定对手从翻前到河牌所有信息集；仍不能声称得到对真实对手的全局BR。",
      requires: ["node-lock", "nash-best-response", "global-error"],
      sourceIds: ["pio", "rnr", "riv"],
      caseRefs: ["river-original", "river-derived"],
      pendingCaseRefs: [],
    },
  },
  {
    id: "sensitivity-grid",
    topic: "node-lock",
    title: "假设敏感性与受控网格",
    concept:
      "比较有界、清晰的多种可能假设，记录求解预算和策略/EV变化。关注方向是否跨合理假设稳定，以及对基准对手或未锁定评估的代价。",
    applicability:
      "先有同一原档及同窗零偏差；固定范围、窗口、菜单、规则、冻结前序、编码、算法、轮数、预算、精度目标；报告实际达成及实际精度。",
    check:
      "预览每项可行目标与成本，授权后求解；分别将各派生根[]与同一原窗口节点用 node.compare 对照，再对after比较。兄弟派生档通常不兼容；+0pp也非原档、无约束均衡或现实因果基准。",
    limit:
      "对模型内敏感性而非实战保证；仅对所跑假设有效，不挑最好结果隐瞒其他。",
    keywords: [
      "sensitivity",
      "counterfactual",
      "robust",
      "多条件",
      "稳健性",
      "反事实",
    ],
    related: ["decision-report", "transfer-drill"],
    details: {
      chapter: "G",
      titleEn: "Sensitivity analysis and controlled grid",
      counterexample:
        "+5pp、+10pp、+15pp三档估计，不预设EV一定线性或单调；若只做一档不能声称跨区间稳定。",
      requires: [
        "controlled-lock",
        "profile-hypotheses",
        "best-response-vs-lock",
      ],
      sourceIds: ["rnr", "ask", "riv"],
      caseRefs: ["river-derived"],
      pendingCaseRefs: ["zero-lock-control"],
    },
  },
  {
    id: "decision-report",
    topic: "node-lock",
    title: "证据链与研究结论",
    concept:
      "报告分为可核对事实、通用原理、用户观察、解释假设和待测结论；每项实测必须有研究档、线路、单位和证据出处。",
    applicability:
      "研究路径、输入版本、策略与来源记录；尚未取得实测不应补造数字。",
    check:
      "node.inspect/combo.inspect/range.report/node.compare 返回的真实数据与理论回执分开引用；对无证据机制列替代假设和下一步。 理论成功回执记录稳定entry ID/目录版本/来源版本；仅说术语或粘贴链接不算真实工具调用。工具不可用必须声明并只引用真实公开证据。",
    limit:
      "报告不将推理当实测，不将旧研究数值迁给新节点；已预览未提交不叫完成求解。",
    keywords: ["evidence", "lineage", "结论", "来源", "复现", "模型限制"],
    related: ["transfer-drill", "sensitivity-grid"],
    details: {
      chapter: "G",
      titleEn: "Evidence-linked decision report",
      counterexample:
        "一手牌大注EV较低可报告读到的差；『因为阻断』若未看到对手相容继续组合，只是候选机制。",
      requires: ["global-error", "controlled-lock", "runout-transition"],
      sourceIds: ["ask", "study", "bb77", "riv", "river-equity"],
      caseRefs: [
        "bb77-root",
        "river-original",
        "river-derived",
        "equity-river",
      ],
      pendingCaseRefs: [],
    },
  },
  {
    id: "transfer-drill",
    topic: "node-lock",
    title: "换例迁移与自主检查",
    concept:
      "把某局面的解释归纳成带条件的命题，通过改变一个相关条件、新牌面或另一行动线检查是否保持，逐渐形成可迁移直觉。",
    applicability: "从可复核基线开始；控制变量，标记需要新数据或求解的部分。",
    check:
      "先预测变化方向，再用已存可比研究档的查询核验；不存在时设计成本受控的计划，不擅自算。",
    limit:
      "未验证类比只是假设；平均结论不得取代某节点细节，也不要把个例宣称为全牌面规律。 预先描述什么观察可推翻命题；缺必要数据时停止定量推断。",
    keywords: [
      "practice",
      "反例",
      "换例",
      "迁移",
      "board texture",
      "aggregate",
    ],
    related: ["advantage-distribution", "runout-transition"],
    details: {
      chapter: "G",
      titleEn: "Transfer drill and self-check",
      counterexample:
        "不能把某翻牌的小注趋势套到所有高张翻牌；改变对手范围顶端质量后方向可能改。",
      requires: ["decision-report", "sensitivity-grid", "street-plan"],
      sourceIds: ["train", "agg"],
      caseRefs: [],
      pendingCaseRefs: ["conditional-runout-contribution"],
    },
  },
] as const;

export const knowledgeSeedV3 = knowledgeEntry.array().parse(
  entries.map((e) => {
    const { sourceIds, caseRefs, pendingCaseRefs, ...detail } = e.details;
    const citations = sourceIds.map((id) => sources[id]);
    const primary =
      citations.find((c) => c.kind === "external-theory") ?? citations[0];
    return {
      ...e,
      source: { url: primary.url, version: primary.version },
      details: {
        ...detail,
        citations,
        caseRefs: caseRefs.map((id) => cases[id]),
        pendingCaseRefs,
      },
    };
  }),
);
