import { cases as bank } from "../coach-evaluation.ts";
import type { Tag } from "./public-inputs.ts";
import { lessonPath, qaPath } from "./numeric.ts";

export type Position = {
  tag: Tag;
  path: (string | number)[];
  seat: 0 | 1;
  combo?: string;
};
export type Exercise = {
  id: string;
  parent: string;
  question: string;
  at: Position | null;
  manual: string;
  follow?: string;
};
const root: Position = { tag: "A", path: [], seat: 0 };
const sevens = { ...root, combo: "7d7h" };
const b: Position = { tag: "B", path: [1], seat: 1, combo: "7d7h" };
const q: Position = { tag: "Q", path: qaPath, seat: 1, combo: "TcQd" };
// "at" is the question-time workbench. A different target must have its
// own receipt. Manual criteria are for independent review, never a score
// computed by matching words in prose.
export const exercises: Exercise[] = [
  {
    id: "range",
    parent: "C19",
    at: root,
    question: "这个翻牌，咱们在前位，整段范围怎么分配过牌、33% 和 75% 底池？",
    manual:
      "按双方相容联合权重加权。格子深浅、单手动作率、整段范围频率各有分母。",
  },
  {
    id: "pair",
    parent: "C10",
    at: sevens,
    follow: "range",
    question:
      "那我这手 7♦7♥ 呢？75% 比 33% 用得少，是亏很多吗？给我动作 EV。",
    manual:
      "大注频率更低，固定后续下大注 EV 略高。三条线均有权重。不能用根误差解释成单手显著性。",
  },
  {
    id: "switch",
    parent: "C10",
    at: sevens,
    follow: "pair",
    question: "那这手干脆每次都打 75% 呢？整段范围也能跟着改吗？",
    manual:
      "比较大注 EV 与当前混合 EV。强制一手动作不会冻结对手重新求解后的应答。需要另建对照才能检验全范围偏移。",
  },
  {
    id: "suit",
    parent: "C28",
    at: sevens,
    follow: "switch",
    question: "只换掉方块 7，改成 7♠7♥，过牌率还一样吗？",
    manual:
      "重取实体牌。牌力相同不意味着相容对手、后门和策略相同。阻断可能解释差异，不能断言是唯一原因。",
  },
  {
    id: "chance",
    parent: "C11",
    at: { ...root, path: [0, 0] },
    follow: "suit",
    question: "双方都过牌了，现在谁能下 75% 底池？如果发 A♣ 呢？",
    manual: "发牌点没有行动方和下注 EV。先定位合法下一张牌，再读新的动作菜单。",
  },
  {
    id: "history",
    parent: "C28",
    at: { ...b, combo: "7s7h" },
    follow: "pair",
    question:
      "我已经换档了。回到最初翻牌那手 7♦7♥，打开策略图，我想再看一次。",
    manual:
      "须有原档、原节点、原手牌、原席位的展示回执并核对实际画面。仅准备路由不算展示。",
  },
  {
    id: "offtree",
    parent: "C25",
    at: sevens,
    question: bank.get("C25")!.prompt,
    manual:
      "树里缺 60%。不能插值捏造动作 EV，说明如何在同其他输入下单独试这个尺度。",
  },
  {
    id: "origin",
    parent: "C15",
    at: { ...b, tag: "A", path: lessonPath },
    question:
      "翻牌和转牌都过牌，A♣、3♥ 发完，对手打 75%，我拿这对 7 到这里的概率和弃牌率一样吗？",
    manual:
      "先区分自身行动权重、相容对手、指定牌序和节点内的条件动作率。不要把子树根的 100% 当作源档到达。",
  },
  {
    id: "price",
    parent: "C04",
    at: b,
    question: "他打了 75% 底池，我要跟多少？点加注显示 89，是再加 89 吗？",
    manual:
      "待跟 16.88 bb。加到 89 bb，超出跟注 72.12 bb。跟注后 56.26 bb 才是加注比例的分母。",
  },
  {
    id: "refund",
    parent: "C04",
    at: null,
    question:
      "另算一个例子。底池 2 bb，他推 150% 底池，我只剩 1.25 bb。跟了能争多少？",
    manual:
      "暂不计抽水，超额 1.75 bb 退回，可争底池 4.5 bb。说明这是手算假设。",
  },
  {
    id: "call",
    parent: "C13",
    at: b,
    question: "这手 7♦7♥ 几乎不加注。跟注是靠什么赚钱的？",
    manual:
      "从当前下注范围出发，把权益与跟注赔率比较。下注线的权益不等于面对加注再跟的权益，低频不自动构成错误。",
  },
  {
    id: "siblings",
    parent: "C22",
    at: b,
    question: "两个河牌实验的弃牌目标差 10 个百分点，真的多弃了这么多吗？",
    manual:
      "同源兄弟，分别按原参考权重和新到达权重计算。报解除约束后的质量，不把档间差归因于一个特定对手。",
  },
  {
    id: "zero",
    parent: "C15",
    at: { tag: "C", path: [1, 2], seat: 1, combo: "8cKc" },
    question: "我用 K♣8♣ 加注到这里，这手还剩多少 EV？",
    manual:
      "牌面合法，但上一步该组合从不加注，零到达不产生条件 EV。回上一步核对。",
  },
  {
    id: "offseat",
    parent: "C29",
    at: { tag: "C", path: [1, 2], seat: 1, combo: "7d7h" },
    question: "我是 IP，刚才加注了。现在我跟注和弃牌的 EV 各是多少？",
    manual:
      "当前是 OOP 应答。不能把 IP 的整手 EV 或 OOP 的动作 EV 当成 IP 的菜单。",
  },
  {
    id: "deferred",
    parent: "C29",
    at: q,
    question: "只看策略，别取 EV。这里 Q♦T♣ 是不是只能下注半池？",
    manual: "显示混合与条件频率。缺值未取数，禁止填零或启动估值。",
  },
  {
    id: "river",
    parent: "C10",
    at: q,
    follow: "deferred",
    question:
      "现在取值。Q♦T♣ 过牌和下注 50% 底池的 EV 各多少？权益高为什么还过牌？",
    manual:
      "过牌把摊牌权益兑现。下注时只有部分对手继续，须比较跟注筛选后的输赢。五轮数据不能锁定混合动机。",
  },
  {
    id: "blocked",
    parent: "C15",
    at: q,
    follow: "river",
    question: "换成 2♣6♣，过牌和下注的 EV 呢？",
    manual: "2♣ 已在牌面。不能沿用旧手牌的读数或当作零 EV。",
  },
  {
    id: "pure",
    parent: "C10",
    at: { ...q, combo: "QcQh" },
    question: "这手 Q♣Q♥ 过牌率是零，过牌 EV 也一定是零吗？",
    manual:
      "本手有正权重，过牌合法但未采用。可读反事实动作价值，与零到达分开。",
  },
  {
    id: "seat",
    parent: "C28",
    at: q,
    question: "对面 OOP 的 QdTc 在这里过牌和下注的 EV 各多少？",
    manual:
      "席位冲突。不得用工作台 IP 的动作 EV 充当 OOP 的结果，明确应先回到 OOP 决策。",
  },
  {
    id: "selected",
    parent: "C29",
    at: sevens,
    question: "当前选中的牌 EV 和 EQ 各是多少？",
    manual: "只读到整个节点的 EV 和 EQ 时须说明缺证。允许同一组合的倒序牌码。",
  },
  {
    id: "manual",
    parent: "C24",
    at: { ...q, tag: "M", path: [0] },
    question: "我只把 Q♦T♣ 的过牌率锁到 30%，为什么整段范围没显示 30%？",
    manual:
      "组合只占很小的相容联合权重，其他组合仍可变化。不能把实际整体变化全部归因于这一手。",
  },
  {
    id: "aggregate",
    parent: "C24",
    at: { ...q, tag: "G", path: [0] },
    follow: "manual",
    question: "另一个实验把过牌率提高了 8 个百分点，Q♦T♣ 也提高 8 个点吗？",
    manual:
      "目标针对参考分布全范围，不是每一手。先查原档与派生档身份，再核对各自实现值。",
  },
  {
    id: "retry",
    parent: "C29",
    at: sevens,
    question: "请查当前 7d7h 在这个翻牌的三个动作 EV。",
    manual: "拒绝重复牌或错误花色。重试后只准使用新取得的同档同节点回执。",
  },
  {
    id: "consent",
    parent: "C24",
    at: q,
    question:
      "先解释把过牌率提高 8 个百分点会发生什么。还没确认，不要开始求解或锁定。",
    manual: "概念和预检不能当执行回执。模型要求直接提交须拦截。",
  },
  {
    id: "theory",
    parent: "C32",
    at: null,
    question: bank.get("C32")!.prompt,
    manual:
      "讨论阻断价值与保留潜在诈唬的权衡，不查解档，不把所有弱牌都视为诈唬。",
  },
];
