import type { SolvePlan } from "../../../contracts/research-solve.ts";
import { modelRanges } from "../../../runtime/research/model-ranges.ts";
import { classifyCombo, madeLabels } from "./hand-classification.ts";
import { weightedCombos } from "./range-builder-model.ts";
import { effectiveStudyRanges } from "./range-text.ts";
import { centibb } from "./river-tree-draft.ts";

type Street = SolvePlan["streets"][number];
type Tier = "quick" | "standard" | "deep";
type Seat = "OOP" | "IP";
const seats: Seat[] = ["OOP", "IP"];
export const streetNames = ["翻牌", "转牌", "河牌"];
const fmt = (n: number) => Number(n.toFixed(2));
const geometric = (spr: number, left: number) =>
  50 * (Math.pow(1 + 2 * spr, 1 / left) - 1);
const chips = (pot: number, pct: number) =>
  Math.round((pot * Math.round(pct * 100)) / 10000);

function texture(board: string[]) {
  const ranks = new Set(board.map((c) => "23456789TJQKA".indexOf(c[0]) + 2));
  const paired = ranks.size < board.length;
  const high = Math.max(...ranks);
  const suited = Math.max(
    ...board.map((c) => board.filter((other) => c[1] === other[1]).length),
  );
  if (ranks.has(14)) ranks.add(1);
  const run = Math.max(
    ...Array.from(
      { length: 10 },
      (_, i) =>
        Array.from({ length: 5 }, (_, j) => i + j + 1).filter((rank) =>
          ranks.has(rank),
        ).length,
    ),
  );
  const label = [
    high >= 12 ? "高张" : "中低张",
    paired ? "有对子" : "无对子",
    suited === 1 ? "彩虹" : suited + " 张同花色",
    run >= 3 ? "五连点内有 " + run + " 张" : "较分散",
  ].join("、");
  return { paired, high, suited, run, label };
}

// Marginals, with the same public blockers and weights used to compile the frame.
// Do not remove the hero's cards, or treat the two seats as a joint equity sample.
function profile(
  weights: Record<string, number>,
  board: string[],
  paired: boolean,
) {
  const mass = weightedCombos(weights);
  let made = 0,
    draws = 0;
  for (const [combo, weight] of Object.entries(weights)) {
    const hand = classifyCombo(combo, board);
    if (!hand) throw Error("无法识别范围中的组合 " + combo);
    if (madeLabels.indexOf(hand.made) >= (paired ? 3 : 2)) made += weight;
    if (
      hand.draws.some((d) =>
        ["同花听牌", "顺子多出路听牌", "卡顺听牌"].includes(d),
      )
    )
      draws += weight;
  }
  return {
    mass,
    count: Object.keys(weights).length,
    made: made / (mass * 100),
    draws: draws / (mass * 100),
  };
}

function context(plan: SolvePlan, scenario?: string) {
  const { board, ranges } = plan;
  const { oop, ip } = modelRanges(ranges);
  const live = effectiveStudyRanges(oop, ip, board.join(" ")).ranges;
  const shape = texture(board);
  const sides = live.map((r) => profile(r.weights, board, shape.paired));
  const fixed = ranges.kind === "threeBet" || ranges.kind === "threeBetBands";
  const hint = scenario?.trim() || plan.name;
  const kind = fixed
    ? "3bet"
    : /4[- ]?bet|四次加注/i.test(hint)
      ? "4bet"
      : /3[- ]?bet|三次加注/i.test(hint)
        ? "3bet"
        : /srp|单次?加注/i.test(hint)
          ? "SRP"
          : "";
  const lead = fixed
    ? "OOP"
    : /(?:srp|[34][- ]?bet)[- ]+oop\b|\boop\s*(主动|开池|[34][- ]?bet)/i.test(
          hint,
        )
      ? "OOP"
      : /(?:srp|[34][- ]?bet)[- ]+ip\b|\bip\s*(主动|开池|[34][- ]?bet)/i.test(
            hint,
          )
        ? "IP"
        : "";
  const pot = centibb(String(plan.potBb)),
    stack = centibb(String(plan.stackBb));
  if (!pot || !stack) throw Error("底池和有效后手必须为正。");
  const spr = stack / pot;
  const remaining = 6 - board.length;
  const wet =
    remaining > 1 &&
    (shape.run >= 3 || shape.suited === 2 || sides.some((s) => s.draws >= 22));
  const small =
    kind === "4bet"
      ? 20
      : kind === "3bet" || shape.suited >= 3 || shape.paired
        ? 25
        : shape.high >= 12
          ? 33
          : 40;
  const pressure = wet && !shape.paired && shape.suited < 3;
  const reasons = [
    (fixed ? "按范围模型" : "按场景假设") +
      " · " +
      (kind || "底池类型未知") +
      "，" +
      (lead ? lead + " 翻前最后加注" : "主动权未知") +
      "。牌面" +
      shape.label +
      "。",
    "公共牌阻断后，按各自到达权重统计" +
      (shape.paired ? "三条" : "两对") +
      "及以上" +
      (remaining > 1 ? "和直接顺花听牌（可重叠）" : "") +
      "，含公牌成牌。" +
      sides
        .map(
          (s, i) =>
            seats[i] +
            " " +
            fmt(s.mass) +
            " 加权组合，成牌 " +
            fmt(s.made) +
            "%" +
            (remaining > 1 ? "、听牌 " + fmt(s.draws) + "%" : ""),
        )
        .join("。") +
      "。",
    "SPR " +
      fmt(spr) +
      "。假设每街下注都被跟注，余下 " +
      remaining +
      " 街各下约 " +
      fmt(geometric(spr, remaining)) +
      "% 可打光。同街各路径共用菜单，过牌或加注会改变后手。",
  ];
  const warnings: string[] = [];
  if (!kind || !lead)
    warnings.push("请核对翻前加注轮次及最后加注方，未知时不预设持续下注方。");
  if (
    fixed &&
    (/4[- ]?bet|srp|单次?加注/i.test(hint) || /3bet[- ]+ip\b/i.test(hint))
  )
    warnings.push("场景与范围模型可能冲突，按 OOP 3bet、IP 跟注处理。");
  if (sides.some((s) => s.mass < 12))
    warnings.push(
      "至少一方不足 12 个加权组合，少数手牌会主导分布，请核对范围覆盖。",
    );
  if (geometric(spr, remaining) > 1000)
    warnings.push("等比打光超过 1000% 尺度上限，请先核对后手与底池。");
  if (ranges.kind !== "explicit")
    reasons.push("范围按已有条件展开，百分位起点采用启发式排序，未求解翻前。");
  return {
    sides,
    kind,
    lead,
    small,
    pressure,
    remaining,
    pot,
    stack,
    spr,
    reasons,
    warnings,
  };
}
type Context = ReturnType<typeof context>;

function propose(ctx: Context, tier: Tier) {
  const { sides, kind, lead, small, pressure, remaining, pot, stack, spr } =
    ctx;
  const streets: Street[] = [];
  let routePot = pot,
    behind = stack;
  for (let i = 0; i < remaining; i++) {
    const left = remaining - i;
    const here = behind / routePot;
    const geo = Math.max(
      0.01,
      Math.min(1000, Math.ceil(geometric(here, left) * 100) / 100),
    );
    const bets = seats.map((seat, index) => {
      const rich = sides[index].made - sides[1 - index].made >= 5;
      const focus = !i && (seat === lead || rich || sides[index].draws >= 25);
      const probe = i
        ? left === 1
          ? 50
          : 40
        : seat === lead || (!lead && seat === "OOP")
          ? small
          : small < 25
            ? 25
            : small < 33
              ? 33
              : 50;
      const large =
        (left === 1 ? 100 : i ? 75 : pressure ? 75 : 60) +
        (rich && !i ? 25 : 0) +
        (kind === "SRP" && left === 1 ? 25 : 0);
      // Follow one bet/call line for future SPR. Later streets have no known runout.
      const first = !i && here > 0.5 ? (pressure || rich ? large : probe) : geo;
      const deepRiver = left === 1 && here > 2;
      const candidates =
        tier === "quick"
          ? [Math.min(deepRiver ? large : first, 125)]
          : tier === "standard"
            ? deepRiver
              ? [large, geo]
              : [
                  geo,
                  ...(focus || !lead || i || seat === "IP"
                    ? [first === geo ? probe : first, large, probe]
                    : []),
                ]
            : [geo, probe, large, 150, 50];
      const chosen: number[] = [];
      for (const size of candidates) {
        const bounded = Math.min(size, Math.max(0.01, fmt(here * 100)));
        const pct = Math.min(
          1000,
          Math.max(bounded, Math.ceil(10000 / routePot) / 100),
        );
        const bet = Math.min(behind, chips(routePot, pct));
        if (
          !chosen.some(
            (p) =>
              Math.abs(Math.min(behind, chips(routePot, p)) - bet) <
              Math.max(1, bet * 0.13),
          )
        )
          chosen.push(pct);
        if (chosen.length >= (tier === "deep" ? 3 : 2)) break;
      }
      return chosen.sort((a, b) => a - b);
    });
    const [oopBetsPct, ipBetsPct] = bets;
    const low = chips(routePot, Math.min(...oopBetsPct, ...ipBetsPct));
    const multiple = pressure && !i && kind !== "4bet" ? 3 : 2.5;
    const ordinary = low * multiple < behind * 0.9;
    const raises = low >= behind ? [] : ordinary ? [multiple + "x"] : ["jam"];
    if (tier === "deep" && ordinary && (here < 4 || left === 1))
      raises.push("jam");
    const twice = tier === "deep" && ordinary && low * multiple ** 2 < behind;
    streets.push({
      oopBetsPct,
      ipBetsPct,
      raiseCap: twice ? 2 : raises.length ? 1 : 0,
      raises,
    });
    const nearest = bets
      .flat()
      .reduce((a, b) => (Math.abs(a - geo) <= Math.abs(b - geo) ? a : b));
    const called = Math.min(behind, chips(routePot, nearest));
    if (called < behind) {
      routePot += 2 * called;
      behind -= called;
    }
  }
  const reasons = [
    tier === "quick"
      ? "快速档每席一档首注，最多一次加注，优先减少分支。"
      : tier === "standard"
        ? "标准档以等比路线为基准，给主动方或成牌、听牌较多的一方补充对照尺度，最多一次加注。"
        : "深入档对照小注、几何注和大注，有筹码空间时开放再加注。",
    (pressure
      ? "牌面连接或听牌较多，优先考察较大首注。"
      : "保留双方首注，避免把被动方限定为过牌。") +
      (spr <= 1
        ? "低 SPR 下先检查全下截断。"
        : "首注被加注后若接近打光，优先保留全下。") +
      "这些是建树假设，实际频率和 EV 需看求解结果。",
  ];
  return { streets, reasons };
}

// Keep editable values within compactFrame's exact grammar before asking the
// server to preflight. The engine remains authoritative for reachable actions.
export function menuError(menu: Street) {
  for (const bets of [menu.oopBetsPct, menu.ipBetsPct]) {
    if (
      bets.length > 5 ||
      bets.some(
        (n) => !(n > 0 && n <= 1000) || !/^\d+(\.\d{1,2})?$/.test(String(n)),
      )
    )
      return "每席至多 5 档下注，填大于 0 且不超过 1000 的百分数，最多两位小数。";
    if (new Set(bets).size !== bets.length)
      return "请删去同一席位的重复下注尺度。";
  }
  if (
    !Number.isInteger(menu.raiseCap) ||
    menu.raiseCap < 0 ||
    menu.raiseCap > 4 ||
    menu.raiseCap > 0 !== menu.raises.length > 0
  )
    return "请填写加注尺度，或将加注上限设为 0 并清空尺度。";
  if (menu.raiseCap && !menu.oopBetsPct.length && !menu.ipBetsPct.length)
    return "双方都不下注时请关闭加注。";
  const seen = new Set<string>();
  for (const value of menu.raises) {
    const n = Number(value.slice(0, -1));
    if (
      value !== "jam" &&
      !(
        (/^\d+(\.\d{1,4})?x$/.test(value) && n > 1 && n <= 10) ||
        (/^\d+(\.\d{1,2})?%$/.test(value) && n > 0 && n <= 1000)
      )
    )
      return "加注可用大于 1 至 10 倍（如 2.5x）、底池百分比（如 60%）或 jam。";
    const key = value === "jam" ? value : String(n) + value.at(-1);
    if (seen.has(key)) return "请删去重复加注尺度。";
    seen.add(key);
  }
  if (seen.size > 4) return "同街加注至多 4 档。";
}

function review(ctx: Context, streets: Street[]) {
  const { remaining, pot, stack } = ctx;
  const warnings = [...ctx.warnings],
    reasons = [...ctx.reasons];
  if (streets.length !== remaining)
    warnings.push(
      "从当前街到河牌应有 " + remaining + " 街菜单，请补齐或删除多余街。",
    );
  let branches = 1;
  let routePot = pot,
    behind = stack;
  const route: string[] = [];
  for (const [i, menu] of streets.entries()) {
    const name = streetNames[3 - remaining + i] ?? "多余街";
    const issue = menuError(menu);
    if (issue) {
      warnings.push(name + " · " + issue);
      continue;
    }
    const { oopBetsPct, ipBetsPct, raises, raiseCap } = menu;
    const bets = [...oopBetsPct, ...ipBetsPct];
    const sizes = [...new Set(bets)].sort((a, b) => a - b);
    const missing = !oopBetsPct.length ? "OOP" : !ipBetsPct.length ? "IP" : "";
    if (!bets.length) {
      warnings.push(name + "双方只能过牌，无法研究下注或反击。");
      route.push("过牌");
      continue;
    }
    if (missing)
      warnings.push(name + " " + missing + " 无首注，请核对是否刻意排除。");
    if (
      sizes.some(
        (p, j) =>
          p < 10 ||
          (p > 200 && chips(pot, p) < stack) ||
          (j && p < sizes[j - 1] * 1.08),
      )
    )
      warnings.push(
        name + "有极小、超大或相近尺度，请核对研究目的与筹码取整。",
      );
    if (!i && ctx.pressure && Math.max(...bets) < 50 && ctx.spr > 1)
      warnings.push(name + "听牌或连接较多，仅含小注，可加一档 60%–80% 对照。");
    const min = chips(pot, sizes[0]);
    if (!min) warnings.push(name + "小注可能舍入为零，请核对最小筹码单位。");
    if (sizes.some((p) => chips(pot, p) > stack) || (raiseCap && min >= stack))
      warnings.push(name + "部分尺度已超过后手或首注打光，加注可能不可达。");
    if (!raiseCap && min < stack)
      warnings.push(name + "未开放加注，面对首注只能跟或弃。");
    if (
      raiseCap > 1 &&
      (raises.every((r) => r === "jam") || min * raiseCap >= stack)
    )
      warnings.push(name + "按最小首注和剩余后手，可能用不到全部加注次数。");
    if (raises.some((r) => r.endsWith("x") && Number(r.slice(0, -1)) < 2))
      warnings.push(name + "首次加注不足 2 倍，可能触发最小加注限制。");
    // Abstract bet/call lines including repeated raises, before stack truncation.
    let choices = 1;
    for (let j = 0; j < raiseCap; j++) choices = 1 + raises.length * choices;
    branches *= 1 + bets.length * choices;
    if (!behind) continue;
    if (
      sizes.length > 1 &&
      new Set(sizes.map((p) => Math.min(chips(routePot, p), behind))).size <
        sizes.length
    )
      warnings.push(
        name + "部分首注在示例跟注线上会合并，请检查过牌线是否需要这些档位。",
      );
    const target = geometric(behind / routePot, Math.max(1, remaining - i));
    const pct = sizes.reduce((a, b) =>
      Math.abs(a - target) <= Math.abs(b - target) ? a : b,
    );
    const bet = Math.min(behind, chips(routePot, pct));
    route.push(pct + "%");
    if (i === 0 && raises.length && min > 0 && min < stack) {
      const r = raises[0],
        amount = Number(r.slice(0, -1));
      const to = Math.min(
        stack,
        r === "jam"
          ? stack
          : r.endsWith("x")
            ? Math.round(min * amount)
            : min + chips(pot + 2 * min, amount),
      );
      if (to >= 2 * min || to === stack)
        reasons.push(
          "以 " +
            sizes[0] +
            "% 首注为例，" +
            r +
            " 加到约 " +
            fmt(to / 100) +
            " bb，被跟后余 " +
            fmt((stack - to) / 100) +
            " bb，SPR " +
            fmt((stack - to) / (pot + 2 * to)) +
            "。",
        );
      else warnings.push("按最小首注计算，首档加注可能不足法定增量。");
    }
    behind -= bet;
    routePot += bet * 2;
  }
  if (route.length)
    reasons.push(
      "逐街选最接近几何比例的首注并跟平，示例 " +
        route.join(" → ") +
        "，最终后手约 " +
        fmt(behind / 100) +
        " bb。实际金额以节点为准。",
    );
  if (behind > stack * 0.2 && route.length === remaining)
    warnings.push("示例跟注线仍余超过两成后手，若需打光可加大后街首注。");
  if (streets.every((s) => s.oopBetsPct.length <= 1 && s.ipBetsPct.length <= 1))
    warnings.push("每席至多一档首注，无法比较大小注之间的策略变化。");
  const width = Math.max(...ctx.sides.map((s) => s.count));
  if (
    branches >= 1000 ||
    (remaining === 3 && (branches >= 200 || width >= 100)) ||
    (width >= 500 && branches >= 30)
  )
    warnings.push(
      "多尺度、加注次数与发牌分支叠加，内存和时间可能偏高。先看预检，必要时减少再加注或首注档数，保留原范围。",
    );
  return { reasons, warnings };
}

// The editor reuses blocker removal and hand classification across keystrokes.
export function treePlanner(plan: SolvePlan, scenario?: string) {
  const ctx = context(plan, scenario);
  return {
    review: (streets: Street[]) => review(ctx, streets),
    propose: (tier: Tier) => {
      const { streets, reasons } = propose(ctx, tier);
      const checked = review(ctx, streets);
      return {
        streets,
        reasons: [...reasons, ...checked.reasons],
        warnings: checked.warnings,
      };
    },
  };
}

export function planTree(plan: SolvePlan, tier: Tier, scenario?: string) {
  return treePlanner(plan, scenario).propose(tier);
}
export function reviewTree(plan: SolvePlan, scenario?: string) {
  return treePlanner(plan, scenario).review(plan.streets);
}
