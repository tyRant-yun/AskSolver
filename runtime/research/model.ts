import {
  solvePlan,
  spot,
  type SolvePlan,
  type Spot,
} from "../../contracts/research-solve.ts";
import { compactFrame } from "../../src/modules/analysis/cpu-adapter.ts";
import {
  generateRange,
  weightedCombos,
} from "../../src/modules/analysis/range-builder-model.ts";
import {
  effectiveStudyRanges,
  parseRange,
  rangeText,
} from "../../src/modules/analysis/range-text.ts";
import { initialStudyDraft } from "../../src/modules/analysis/study-draft.ts";
import {
  capacity,
  validateRanges,
  type Ranges,
} from "../../src/modules/analysis/studio-line.ts";
import { allCombos } from "../../src/modules/study/domain.ts";
import { buildLine } from "./line.ts";
import { problem } from "./observe.ts";

const total = allCombos.length;

function checked<T>(build: () => T): T {
  try {
    return build();
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    throw problem("INVALID_INPUT", error.message);
  }
}

function linear(top: number, mix: number) {
  const weights = generateRange("linear", top, {});
  for (const combo of Object.keys(weights)) weights[combo] *= mix / 100;
  return weights;
}

function threeBet(
  r: Extract<Spot["ranges"], { kind: "threeBet" | "threeBetBands" }>,
) {
  if (r.fourBetTopPct > r.openPct)
    throw Error("4bet 的候选范围不能超过开池范围");
  const line: Ranges = {
    open: linear(r.openPct, 100),
    three: linear(r.threeBetTopPct, r.threeBetMixPct),
    four: linear(r.fourBetTopPct, r.fourBetMixPct),
    call: {},
    defend: {},
    last: {},
  };
  // Studio's "defend" is the opener's call of a 3bet. Its per-combo
  // capacity includes the original open reach and excludes the 4bet share.
  const open = weightedCombos(line.open);
  const available = capacity(line, "defend");
  const remaining = weightedCombos(available);
  if (r.kind === "threeBetBands") {
    if (r.fourBetTopPct > r.continueTopPct || r.continueTopPct > r.openPct)
      throw Error("需要 4bet 候选带 ≤ 总继续带 ≤ 开池带");
    // Absolute percentiles share the same ranking. Subtract by combo even
    // when both boundaries cut across the same mixed hand class.
    line.defend = capacity(
      { ...line, open: linear(r.continueTopPct, 100) },
      "defend",
    );
    if (!weightedCombos(line.defend) || !weightedCombos(line.three))
      throw Error("跟注和 3bet 都需要正权重");
  } else {
    const target = (r.callBasis === "open" ? open : total) * (r.callPct / 100);
    if (!open || !target || !remaining || !weightedCombos(line.three))
      throw Error("开池、3bet 和扣除 4bet 后的跟注范围都必须有正权重");
    // Summing mixed weights can differ by a few ULPs at exact exhaustion.
    const fraction = target / remaining;
    if (fraction > 1 + 1e-12)
      throw Error(
        "跟注量超过开池扣除 4bet 后的可用组合量，请检查跟注比例和分母",
      );
    line.defend = generateRange(
      "band",
      fraction >= 1 ? 100 : fraction * 100,
      available,
    );
  }
  const { three, defend, four } = validateRanges(line);
  // Sum the actual residual per hand to avoid a negative fold count when
  // the two range dictionaries accumulate their totals in different orders.
  const fold =
    Object.entries(available).reduce(
      (sum, [combo, weight]) => sum + (weight - (defend[combo] ?? 0)),
      0,
    ) / 10000;
  const action = (mass: number, fromOpen = false) => ({
    weightedCombos: mass,
    allPct: (mass / total) * 100,
    openPct: fromOpen ? (mass / open) * 100 : null,
  });
  return {
    oop: rangeText(three),
    ip: rangeText(defend),
    actions: {
      open: action(open),
      threeBet: action(weightedCombos(three)),
      fourBet: action(weightedCombos(four), true),
      call: action(weightedCombos(defend), true),
      fold: action(fold, true),
    },
  };
}

function modelRanges(ranges: Spot["ranges"]) {
  if (ranges.kind === "threeBet" || ranges.kind === "threeBetBands")
    return { ...threeBet(ranges), line: null };
  if (ranges.kind === "explicit")
    return { oop: ranges.oop, ip: ranges.ip, actions: null, line: null };
  const oop = buildLine(ranges.oop);
  const ip = buildLine(ranges.ip);
  return { oop: oop.text, ip: ip.text, actions: null, line: { oop, ip } };
}

function prepare(input: Spot) {
  const { ranges, hero } = input;
  const { oop, ip, actions, line } = modelRanges(ranges);
  const boardText = input.board.join(" ");
  const { board, ranges: live } = effectiveStudyRanges(oop, ip, boardText);

  function seat(text: string, index: 0 | 1) {
    const side = live[index];
    return {
      inputCount: side.inputCount,
      effectiveCount: side.effectiveCount,
      blockedCount: side.excluded.length,
      inputWeightedCombos: weightedCombos(parseRange(text)),
      effectiveWeightedCombos: weightedCombos(side.weights),
    };
  }

  function heroSummary() {
    if (!hero) return null;
    const { combo, seat } = hero;
    const [key] = Object.keys(parseRange(combo));
    const a = combo.slice(0, 2);
    const b = combo.slice(2);
    if (board.includes(a) || board.includes(b))
      throw Error("英雄手牌与公共牌冲突");
    const weight = live[seat].weights[key];
    if (!(weight > 0)) throw Error("英雄组合在该席位的有效范围中没有权重");
    const opponent = Object.keys(live[1 - seat].weights);
    if (!opponent.some((c) => !c.includes(a) && !c.includes(b)))
      throw Error("英雄组合没有相容的对手组合");
    return { seat, combo, weight: weight / 10000 };
  }

  const notes = [
    "上树时只排除公共牌阻断，保留双方原始权重。英雄手牌仅作校验，权重为 0 到 1 的比例。",
    "行动尺度按各节点的底池和有效后手计算。筹码用尽或无合法尺度时，加注可能提前结束。",
  ];
  if (ranges.kind === "threeBet" || ranges.kind === "threeBetBands") {
    notes.unshift(
      "采用范围编辑器的线性启发式排序，未求解翻前均衡。OOP 为 3bet 方，IP 为开池后跟注方。",
      "动作比例按公共牌阻断前的加权组合计算。allPct 以 1326 组合为分母，openPct 以开池量为分母。",
      ranges.kind === "threeBetBands"
        ? "IP 按全部 1326 的前 " +
            ranges.continueTopPct +
            "% 继续，扣除每手 4bet 后的剩余权重全部跟注，余下开池牌弃牌。"
        : "IP 从开池范围扣除 4bet 后由强至弱跟注，边界同类按比例分配，余量弃牌。",
    );
  }
  if (line) {
    notes.unshift(
      "每席独立按给定顺序到达，仅目标行动进入下一步。行动名称是输入标签，不推断牌谱。topPct 使用范围编辑器的线性启发式排序。",
      "各步均在公共牌阻断前计算。allPct 以 1326 为分母，inputPct 以该步输入的加权组合量为分母，剩余量为其他行动。追踪权重为 0 到 1 的比例。",
    );
  }
  return {
    oop,
    ip,
    boardText,
    summary: {
      kind: ranges.kind,
      board,
      actions,
      ...(line && {
        line: {
          oop: line.oop.summary(board, live[0].weights),
          ip: line.ip.summary(board, live[1].weights),
        },
      }),
      ...(ranges.kind === "threeBetBands" && {
        continueTopPct: ranges.continueTopPct,
      }),
      callBasis: ranges.kind === "threeBet" ? ranges.callBasis : null,
      oop: seat(oop, 0),
      ip: seat(ip, 1),
      hero: heroSummary(),
      notes,
    },
  };
}

export function rangePreview(input: Spot) {
  return checked(() => {
    const parsed = spot.safeParse(input);
    if (!parsed.success)
      throw Error("请检查公共牌、范围、百分比或英雄手牌格式");
    return prepare(parsed.data).summary;
  });
}

function menus(plan: SolvePlan) {
  const streets = (["flop", "turn", "river"] as const).slice(
    plan.board.length - 3,
  );
  if (streets.length !== plan.streets.length)
    throw Error("每街需要一份行动菜单，请从当前街依次填写到河牌");
  const result = { ...initialStudyDraft.streetMenus };
  for (const [i, street] of streets.entries()) {
    const { oopBetsPct, ipBetsPct, raiseCap, raises } = plan.streets[i];
    if (raiseCap > 0 !== raises.length > 0)
      throw Error("加注上限与加注尺度不一致，关闭加注时请清空尺度");
    if (raiseCap && !oopBetsPct.length && !ipBetsPct.length)
      throw Error("同街双方均无下注尺度，无法配置加注");
    const unique = raises.map((value) =>
      value === "jam"
        ? value
        : String(Number(value.slice(0, -1))) + value.at(-1),
    );
    if (new Set(unique).size !== raises.length) throw Error("同街加注尺度重复");
    const raise = "@" + raiseCap + ":" + raises.join(",");
    result[street] = [oopBetsPct, ipBetsPct].map((bets) => {
      if (new Set(bets).size !== bets.length)
        throw Error("同席同街下注尺度重复");
      return { bet: bets.map((pct) => pct + "%").join(","), raise };
    });
  }
  return result;
}

export function compileSolve(input: SolvePlan) {
  return checked(() => {
    const parsed = solvePlan.safeParse(input);
    if (!parsed.success)
      throw Error(
        "求解参数无效，请检查 " + parsed.error.issues[0].path.join("."),
      );
    const plan = parsed.data;
    const { boardText, oop, ip, summary } = prepare(plan);
    const frame = compactFrame({
      ...initialStudyDraft,
      board: boardText,
      oop,
      ip,
      pot: String(plan.potBb),
      stack: String(plan.stackBb),
      streetMenus: menus(plan),
    });
    return { frame, summary };
  });
}
