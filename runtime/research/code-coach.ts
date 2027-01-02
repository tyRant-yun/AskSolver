import { z } from "zod";
import type { askAgent } from "../../contracts/research-agent.ts";
import { researchOpAllowed } from "../../contracts/research-grant.ts";
import { ledgerFacts } from "../../contracts/research-ledger.ts";
import {
  studyCombo,
  studyMeta,
  studyRange,
} from "../../contracts/solver/offline-study.ts";
import {
  comboHand,
  comboKey,
} from "../../src/modules/analysis/workbench-data.ts";
import { classifyCombo } from "../../src/modules/analysis/hand-classification.ts";
import {
  actionSizeNumbers,
  actionCommitmentContext,
} from "../../src/modules/analysis/action-label.ts";
import {
  position,
  samePosition,
  type Position,
} from "./small-model-position.ts";
import { consistentComboValues, verifiedValueNode } from "./numeric-coach.ts";
import type { ValuePolicy } from "./coach-value-policy.ts";

type Question = z.infer<typeof askAgent>;
type Read = (
  op: "combo.inspect" | "range.report",
  input: unknown,
) => Promise<unknown>;
const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
const fmt = (v: number) => Number(v.toFixed(4)).toString();
// Don't round small positive support to a pure action.
const pct = (v: number) =>
  v > 0 && v < 0.0001
    ? "<0.0001%"
    : v < 100 && v > 99.9999
      ? ">99.9999%"
      : fmt(v) + "%";
const seat = (s: number) => (s === 0 ? "OOP" : "IP");
const words = {
  check: "过牌",
  call: "跟注",
  fold: "弃牌",
  bet: "下注",
  raise: "加注",
};
const rowSchema = studyRange.shape.rows.element;
const nodeOf = (data: unknown) =>
  z.object({ node: z.unknown() }).safeParse(data).data?.node;
const source = z.object({
  node: z.object({
    units: studyMeta.shape.units,
    assessment: z.unknown(),
    mode: studyMeta.shape.mode,
    quality: z.unknown(),
    harnessSourceQuality: z.string().optional(),
    lockReference: z
      .object({ sourcePolicySha256: z.string().optional() })
      .optional(),
  }),
});
const initial = z.object({
  revision: z.uuid(),
  node: z.object({ ledgerFacts, frequencies: z.array(z.number()).nullable() }),
  facts: z.object({
    board: z.string().array(),
    actions: z.string().array(),
    actor: z.number().nullable(),
    frequencies: z.array(z.number()).nullable(),
    potBb: z.number(),
    absoluteReach: z.number(),
    combo: rowSchema.optional(),
  }),
});

// Closed, whole-question grammar. No history, generated prose or guessed
// action/number becomes a read argument or a claim.
type Plan =
  | {
      kind: "rates" | "trade" | "preview" | "clarify" | "scope";
      ref: "current";
    }
  | { kind: "class"; ref: "range.report" }
  | { kind: "values"; ref: "combo.inspect" }
  | { kind: "suits"; ref: "combo.inspect"; pair: string[] }
  | { kind: "deal"; ref: "current"; card: string };

function plan(question: string, rules: ValuePolicy): Plan | undefined {
  // Keep a leading cache-only qualifier inside the authenticated route.
  // Never strip it if the host cannot enforce the restriction on both lanes.
  const cached =
    rules.ev.access === "existing" && rules.eq.access === "existing";
  const t = question
    .normalize("NFKC")
    .replace(/[\s,。?!，]/gu, "")
    .replace(/^(?:请问|请|那)/u, "");
  const ref = "current";
  if (
    /^(?:这|这里|这手|当前策略|这个解|这个策略)(?:就|一定|真)?(?:是|算|算是)(?:标准|真正的)?(?:GTO|均衡)(?:吗|么)?$/i.test(
      t,
    )
  )
    return { kind: "scope", ref };
  if (/^(?:这手|这张牌|这里|它|这个)(?:呢|怎么办|怎么说)$/.test(t))
    return { kind: "clarify", ref };
  if (
    /^(?:如果|假设|预览|要是)(?:把)?(?:对手|对方|我的|双方)?(?:的)?(?:范围|下注范围|下注频率|行动线|牌面|下注尺度)(?:换了|改变|变化|变宽|变紧|变窄|提高|降低|改了|翻倍)(?:呢|会怎样|怎么办|怎么验证)?$/.test(
      t,
    )
  )
    return { kind: "preview", ref };
  const deal =
    /^(?:如果|假设|换到)?(?:转牌|河牌)(?:是|发|换成|来)?([A-Za-z0-9]{2})(?:呢|会怎样|怎么办|怎么打)?$/.exec(
      t,
    );
  if (deal) return { kind: "deal", ref, card: deal[1] };
  const pair =
    /^(?:比较|对比|为什么)?([a-zA-Z0-9]{4})(?:和|与|对比|跟|vs)([a-zA-Z0-9]{4})(?:的|为什么)?(?:花色|下注|策略|频率|打法|区别|差异|不同|差别这么大|差这么多|不一样|有何区别|有什么区别)*$/.exec(
      t,
    );
  if (pair) return { kind: "suits", ref: "combo.inspect", pair: pair.slice(1) };
  const bodyOf = (text: string) =>
    text
      .replace(/^(?:为什么|为何)(这手牌?|这个组合)/, "$1为什么")
      .replace(
        /^(?:讲讲|解释一下|解释|看看|查一下)?(?:当前选中的组合|选中组合|当前组合|这手牌|这手|这里|这个组合|当前节点)(?:在这里|在这|的)?/u,
        "",
      );
  const body = bodyOf(t);
  const cachedBody = cached
    ? bodyOf(
        t.replace(
          /^(?:只|仅)(?:使用|读取|读|用|查)?(?:缓存|已有(?:的)?(?:数据|结果|记录))/u,
          "",
        ),
      )
    : body;
  if (
    /^(?:和|与|对比)?(?:同牌类|整个牌类|牌类|同类手牌)(?:和全范围|与范围)?(?:的)?(?:区别|有何区别|有什么区别|策略|频率|怎么打|有什么不同|一样吗)?$/.test(
      body,
    )
  )
    return { kind: "class", ref: "range.report" };
  if (
    /^(?:各|每个)?(?:动作|行动)?EV(?:和|与|跟|对比)(?:EQ|权益|胜率)(?:的)?(?:区别|有何区别|有什么区别|分别是多少|是多少|怎么看|怎么理解)?$/i.test(
      cachedBody,
    )
  )
    return { kind: "values", ref: "combo.inspect" };
  if (
    /^(?:(?:跟|与|和|对比|相比)?(?:全|整个)?范围)?(?:的)?(?:过牌|下注|行动|加注|跟注|弃牌)?(?:策略|频率|比例|概率|尺度|大小|有什么区别|有何不同|一样吗|怎么打)(?:分别|是|为)?(?:多少|多大|怎样|是什么)?$/.test(
      body,
    )
  )
    return { kind: "rates", ref };
  if (
    /^(?:为什么|为何|怎么|如何|讲讲|解释)?(?:要|会|还要|选择)?(?:混合|混打|有时)?(?:过牌|下注|加注|跟注|弃牌|打)(?:(?:和|还是|或|与|有时)(?:过牌|下注|跟注|加注|弃牌))?(?:这么少|这么多|这么低|这么高)?(?:讲讲|解释一下|解释)?(?:两种打法|两者|这样打)?(?:的)?(?:取舍|思路|原因|利弊|怎么选)?$/.test(
      body,
    ) ||
    /^(?:为什么|为何)(?:混合|混打|这么打|这样打|要混合)$/.test(body)
  )
    return { kind: "trade", ref };
}

function menu(p: Position, l: z.infer<typeof ledgerFacts>) {
  const { actor, actions, potBb } = p.view;
  if (
    actor === null ||
    l.status !== "verified" ||
    l.potBb !== potBb ||
    actor !== l.actor ||
    !l.streetCommitmentsBb ||
    l.actions.length !== actions.length ||
    !same(
      p.id.path,
      l.history.map((h) => (h.kind === "deal" ? h.card : h.index)),
    )
  )
    return;
  // A verified ledger is the source of history. Cross-check the physical
  // runout and acting order before using it as a description of this line.
  const board = [...p.id.rootBoard];
  let prior: number | undefined;
  for (const step of l.history) {
    if (step.kind === "deal") {
      board.push(step.card);
      prior = 1;
    } else {
      if (
        step.actor === prior ||
        !/^(?:check|call|fold|(?:bet|raise)-to:[1-9]\d{0,9})$/.test(step.action)
      )
        return;
      prior = step.actor;
    }
  }
  if (
    prior === actor ||
    !same(board, p.id.board) ||
    new Set(p.id.actions).size !== actions.length
  )
    return;
  const context = { actor, potBb, investedBb: l.streetCommitmentsBb };
  const call = actionCommitmentContext(context)?.outstandingBb;
  if (
    call === undefined ||
    l.outstandingBb !== call ||
    l.callCostBb !== (call || null)
  )
    return;
  const names: string[] = [];
  for (const [i, a] of l.actions.entries()) {
    if (a.index !== i || actions[i].action !== a.action) return;
    if (a.action === "call" || a.action === "check" || a.action === "fold") {
      if ((a.action === "call" && !call) || (a.action === "check" && call))
        return;
      names.push(
        words[a.action] + (a.action === "call" ? " " + fmt(call) + " bb" : ""),
      );
      continue;
    }
    const [verb, cbb] = a.action.split("-to:");
    const to = Number(cbb) / 100,
      n = actionSizeNumbers(to, context);
    if (
      !n ||
      a.toBb !== to ||
      n.relativePotFraction !== a.relativePotFraction ||
      n.relativePotBasis !== a.relativePotBasis ||
      n.increaseAboveCallBb !== a.increaseAboveCallBb ||
      n.addedBb !== a.addedBb ||
      (verb === "raise") !== call > 0
    )
      return;
    names.push(
      (call ? "加注到 " : "下注到 ") +
        fmt(to) +
        " bb（" +
        (call
          ? "超出跟注 " + fmt(n.increaseAboveCallBb) + " bb，占跟注后底池 "
          : "占底池 ") +
        pct(n.relativePotFraction * 100) +
        "）",
    );
  }
  return names;
}

function physical(p: Position, raw: unknown, target: string) {
  const row = rowSchema.safeParse(raw).data;
  const c = p.view.combo;
  if (
    !row ||
    !c ||
    c.status !== "available" ||
    !c.strategyPct ||
    c.strategyPct.some((x) => x < 0 || x > 100) ||
    row.combo.match(/../g)?.some((card) => p.id.board.includes(card)) ||
    Math.abs(row.reach * row.opponentMass - row.jointMass) >
      Math.max(1e-14, row.jointMass * 1e-7) ||
    row.reach <= 0 ||
    row.opponentMass <= 0 ||
    comboKey(row.combo) !== comboKey(target) ||
    row.handClass !== comboHand(target) ||
    row.combo !== c.cards
  )
    return;
  const made = classifyCombo(row.combo, p.id.board, true);
  if (!made || made.made !== c.made) return;
  return {
    ...c,
    rates: c.strategyPct,
    row,
    description: [made.made, ...made.details].join(" · "),
  };
}

const gap = "证据不足，请核对当前行动席、合法手牌和有正到达权重的节点。";
const missing = "补充证据未核实，仅保留提问时的读数。";
export async function codeCoach(
  q: Question,
  raw: unknown,
  revision: string,
  rules: ValuePolicy,
  read: Read,
  incomplete: () => void = () => {},
) {
  if (
    q.uiLocale === "en" ||
    q.fixedReasoning ||
    q.resultJobId ||
    (q.config.researchBudget !== undefined &&
      q.config.researchBudget !== "auto") ||
    q.selection ||
    !q.focus ||
    !researchOpAllowed(q, "view.current", {})
  )
    return;
  const task = plan(q.question, rules);
  if (!task) return;
  if (task.kind === "clarify")
    return "你想比较哪个组合、动作或牌面？请明确要看的对象。";
  // Parse into a detached snapshot before the first await.
  const base = initial.safeParse(raw).data,
    src = structuredClone(source.safeParse(raw).data),
    p = position(raw, rules, q.focus);
  if (!base || !src || !p || base.revision !== revision) return gap;
  const { view: v, id } = p,
    { facts, node } = base,
    l = node.ledgerFacts;
  const { actor, board, seat: s, studyId, path } = id;
  const rates = v.actorRangePct,
    names = menu(p, l);
  if (
    actor !== s ||
    !names ||
    !rates ||
    rates.some((x) => x < 0 || x > 100) ||
    !names.length ||
    names.length > 16 ||
    !same(facts.actions, id.actions) ||
    !same(facts.board, board) ||
    facts.actor !== actor ||
    facts.absoluteReach !== v.absoluteReach ||
    !same(facts.frequencies, node.frequencies) ||
    facts.potBb !== v.potBb
  )
    return gap;
  const line = l.history
    .map((h) => {
      if (h.kind === "deal") return h.card;
      const [verb, amount] = h.action.split("-to:");
      return (
        seat(h.actor) +
        " " +
        words[verb as keyof typeof words] +
        (amount ? "到 " + fmt(Number(amount) / 100) + " bb" : "")
      );
    })
    .join(" → ");
  const quality = {
    unknown: "未知",
    met: "整体达标",
    unmet: "整体未达标",
    "not-evaluated": "未评估",
  }[v.quality];
  const head =
    "提问时 · " +
    board.join(" ") +
    " · " +
    (line ? line + " → " : "") +
    seat(actor) +
    " 行动 · 底池 " +
    fmt(v.potBb) +
    " bb";
  const mode = {
    "fixed-policy": "固定策略",
    response: "响应策略",
    equilibrium: "均衡求解",
  }[src.node.mode];
  const scope =
    "限本研究设置的范围和行动树（" +
    mode +
    "），质量" +
    quality +
    "，不能据此认定为 GTO。";
  if (task.kind === "scope")
    return [
      head,
      scope,
      "均衡要求在同一博弈和约束下，双方单独改变策略都不能提高收益。先核对双方起始范围、可选尺寸、锁定条件和整体误差。即便在树内达标，也不能外推到任意对手。",
    ].join("\n");
  if (task.kind === "deal") {
    const next = q.question.includes("转牌") ? 3 : 4;
    if (
      board.length !== next ||
      !/^[2-9TJQKA][cdhs]$/.test(task.card) ||
      [...board, ...(q.focus.combo?.match(/../g) ?? [])].includes(task.card)
    )
      return "街次或牌张不合法，请检查公共牌和手牌。";
    return (
      head +
      "\n请先确认通往 " +
      task.card +
      " 的完整行动线，并选择相应发牌节点。不能把此处策略移到新牌面。"
    );
  }
  if (task.kind === "preview")
    return (
      head +
      "\n仅作反事实预览。固定其余范围、牌面、筹码和尺寸，只改变指定条件。新输入须单独核验到达权重、策略与动作 EV，原结果不能预测变化方向。未执行求解或锁定。"
    );

  const absent = Object.entries(words).filter(
    ([k, w]) =>
      q.question.includes(w) && !id.actions.some((a) => a.split("-")[0] === k),
  );
  const target = q.focus.combo;
  if (!target && task.kind === "rates" && !/这手|组合/.test(q.question)) {
    const h = v.hand;
    if (h && (!h.strategyPct || h.strategyPct.some((x) => x < 0 || x > 100)))
      return gap;
    return [
      head,
      scope,
      ...names.map(
        (name, i) =>
          name +
          " · " +
          (h?.strategyPct
            ? h.name + " 牌类 " + pct(h.strategyPct[i]) + " · "
            : "") +
          "全范围 " +
          pct(rates[i]),
      ),
      ...(absent.length
        ? ["当前菜单没有" + absent.map(([, w]) => w).join("、") + "。"]
        : []),
    ].join("\n");
  }
  const c = target && physical(p, facts.combo, target);
  if (!target || !c) return gap;
  const rows = [
    { label: c.cards, values: c.rates },
    { label: "全范围", values: rates },
  ];
  const notes: string[] = [];
  const at = { studyId, path: [...path], seat: s };
  async function fetchRow(op: "combo.inspect", combo: string, values: boolean) {
    const data = await read(op, {
      ...at,
      combo,
      includeValues: values,
    });
    const other = position(data, rules);
    if (
      !other ||
      other.id.seat !== s ||
      (values && !verifiedValueNode(other.id, nodeOf(data))) ||
      !samePosition(p!, other) ||
      !same(src, source.safeParse(data).data)
    )
      return;
    const result = physical(other, data, combo);
    if (
      values &&
      result &&
      facts.combo &&
      !same(
        [
          result.row.strategy,
          result.row.reach,
          result.row.opponentMass,
          result.row.jointMass,
        ],
        [
          facts.combo.strategy,
          facts.combo.reach,
          facts.combo.opponentMass,
          facts.combo.jointMass,
        ],
      )
    )
      return;
    return result;
  }
  if (absent.length)
    notes.push("当前菜单没有" + absent.map(([, w]) => w).join("、") + "。");
  else if (task.kind === "class") {
    const hand = comboHand(target);
    const data = await read(task.ref, {
      ...at,
      hand,
      includeValues: false,
    });
    const other = position(data, rules),
      h = other?.view.hand;
    const group = studyRange.shape.classes.valueType.safeParse(
      (data as { classes?: Record<string, unknown> })?.classes?.[hand],
    ).data;
    if (
      other &&
      other.id.seat === s &&
      samePosition(p, other) &&
      same(src, source.safeParse(data).data) &&
      h?.name === hand &&
      h.strategyPct &&
      h.strategyPct.every((x) => x >= 0 && x <= 100) &&
      group?.combos.some((x) => comboKey(x) === comboKey(target)) &&
      new Set(group.combos.map(comboKey)).size === group.combos.length &&
      group.combos.every((x) => comboHand(x) === hand)
    ) {
      rows.splice(1, 0, { label: hand + " 牌类", values: h.strategyPct });
      notes.push("牌类按该类到达这里的兼容权重汇总，不等于任选一种花色。");
    } else {
      incomplete();
      notes.push(missing);
    }
  } else if (task.kind === "suits") {
    const valid = task.pair.every(
      (x) =>
        studyCombo.safeParse(x).success &&
        !x.match(/../g)?.some((a) => board.includes(a)) &&
        comboHand(x) === comboHand(target),
    );
    const peer = task.pair.filter((x) => comboKey(x) !== comboKey(target));
    if (!valid || peer.length !== 1)
      return "请指定两个同牌类、合法且不同的组合，其中一个须为当前选择。";
    const b = await fetchRow(task.ref, peer[0], false);
    if (!b) {
      incomplete();
      notes.push(missing);
    } else {
      rows.splice(1, 0, { label: b.cards, values: b.rates });
      const diff = (x: string, y: string) =>
        x
          .match(/../g)!
          .filter((a) => !y.includes(a))
          .join("、");
      notes.push(
        b.cards +
          " 为" +
          b.description +
          "。相比 " +
          b.cards +
          "，" +
          c.cards +
          " 多移除 " +
          diff(c.cards, b.cards) +
          "，释放 " +
          diff(b.cards, c.cards) +
          "。",
      );
      notes.push(
        "这会改变可能的对手组合，不能单凭花色归因。需核对对手继续范围及各分支收益。",
      );
    }
  } else if (task.kind === "values") {
    // Only this explicit value question may join the existing, budgeted
    // reader. A policy archive and a legacy stored archive have distinct
    // ready states. Never promote missing values by trusting a status alone.
    const canRead =
      rules.ev.access !== "none" &&
      rules.eq.access !== "none" &&
      !rules.frequencyOnly &&
      (rules.ev.eager || rules.eq.eager);
    const deferred =
      id.valueAvailability === "stored-deferred" ||
      id.valueAvailability === "deferred";
    const b = deferred
      ? canRead
        ? await fetchRow(task.ref, target, true)
        : undefined
      : verifiedValueNode(id, nodeOf(raw))
        ? c
        : undefined;
    const values =
      b &&
      same(c.rates, b.rates) &&
      consistentComboValues(b.row, id.actions.length)
        ? b
        : undefined;
    const ev = values?.actionEvBb;
    const eq = values?.eqPct;
    if (values?.evBb != null)
      notes.push("组合 EV " + fmt(values.evBb) + " bb（按当前策略）。");
    const parts: string[] = [];
    if (eq != null && eq >= 0 && eq <= 100)
      parts.push("EQ 约 " + pct(eq) + "。");
    if (ev?.some((x) => x !== null)) {
      parts.push(
        "固定后续策略的动作 EV 为 " +
          ev
            .flatMap((x, i) =>
              x === null ? [] : [names[i] + " " + fmt(x) + " bb"],
            )
            .join("，") +
          "。",
      );
      if (ev.length === 2 && ev[0] !== null && ev[1] !== null) {
        const d = ev[1] - ev[0];
        if (Math.abs(d) >= 0.0001)
          parts.push(
            names[d > 0 ? 1 : 0] +
              " 的记录 EV 高 " +
              fmt(Math.abs(d)) +
              " bb。整体精度不能界定此处误差。",
          );
      }
    }
    if (parts.length) notes.push(parts.join(""));
    const gaps = [
      ...(values?.evBb == null ? ["组合 EV"] : []),
      ...(!ev || ev.some((x) => x === null) ? ["动作 EV"] : []),
      ...(eq == null || eq < 0 || eq > 100 ? ["EQ"] : []),
    ];
    if (gaps.length) {
      incomplete();
      notes.push(gaps.join("、") + " 未完整核实，缺值不作零处理。");
    }
    notes.push(
      "EQ 衡量摊牌权益。动作 EV 还计入弃牌、投入及后续行动，权益高不能推出下注更好。",
    );
  } else if (task.kind === "trade") {
    const check = id.actions.indexOf("check");
    const bets = id.actions.flatMap((a, i) =>
      a.startsWith("bet-to:") ? [i] : [],
    );
    if (check >= 0 && bets.length) {
      const delta = bets.reduce((sum, i) => sum + c.rates[i] - rates[i], 0);
      if (Math.abs(delta) >= 0.0001)
        notes.push(
          "合计下注频率比全范围" +
            (delta > 0 ? "高 " : "低 ") +
            fmt(Math.abs(delta)) +
            " 个百分点。",
        );
      notes.push(
        c.rates[check] > 0 && bets.some((i) => c.rates[i] > 0)
          ? "过牌与下注都有正权重，混合不证明两者等值。"
          : "不能把零权重动作解释为本组合在混合。",
      );
      notes.push(
        "取舍假设。过牌省下当前投入，也可能让对方实现权益。下注可能让弱牌付费或迫使有权益的牌弃掉，也可能只留下更强的牌。要判断主因，需看对手继续范围和动作 EV。",
      );
    } else if (id.actions.includes("call") && id.actions.includes("fold")) {
      notes.push(
        "跟注要比较继续后的净收益和弃牌基准。" +
          (id.actions.some((x) => x.startsWith("raise-to:"))
            ? "加注还要考虑对手弃牌与继续的可能。"
            : "") +
          "仅凭频率不能确认原因。",
      );
    } else notes.push("请先核对实际可选动作，再比较各分支收益。");
  }
  return [
    head,
    c.cards + " · " + c.description + "。" + scope,
    ...names.map(
      (name, i) =>
        name +
        " · " +
        rows.map((r) => r.label + " " + pct(r.values[i])).join(" · "),
    ),
    "每列只在该组到达本节点的兼容组合中统计，频率不是到达率。",
    ...notes,
  ].join("\n");
}
