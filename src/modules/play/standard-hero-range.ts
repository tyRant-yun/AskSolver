import type { HeroReferenceRange, ReviewInput } from "./review";
import {
  positions as seatNames,
  sixmaxPositions,
  type SixmaxPosition,
} from "./seating";
import {
  FixedTablePolicyEngine,
  type PolicyContext,
  type PolicySource,
  type RangeOptions,
} from "../../../engines/policy-core/index";

export type HeroReferenceOptions = RangeOptions;
export type HeroReferenceSource = PolicySource;

type SixmaxContext = Omit<
  PolicyContext,
  "players" | "position" | "path" | "sourceHash"
> & {
  players: 6;
  position: SixmaxPosition;
  path: (Omit<PolicyContext["path"][number], "position"> & {
    position: SixmaxPosition;
  })[];
};
type ReviewContext = (PolicyContext & { players: 2 }) | SixmaxContext;

/** Preserve all six physical positions without widening the pinned HU engine's inputs. */
export function policyContext(input: ReviewInput): ReviewContext {
  const s = input.snapshot;
  const publicState = {
    startingStacks:
      s.sng?.startingStacks ?? Array(s.players).fill(100 * (s.stackBb ?? 100)),
    smallBlind: s.sng?.smallBlind ?? (s.sng?.bigBlind ?? 100) / 2,
    bigBlind: s.sng?.bigBlind ?? 100,
    board: s.board ?? [],
  };
  function history<P extends string>(position: (seat: number) => P) {
    return (s.events ?? [])
      .slice(0, input.sequence)
      .filter((e) => e.street === 0)
      .map((e) => ({
        position: position(e.actor),
        kind: e.kind,
        ...(e.kind === "raise" ? { amount: e.amount } : {}),
      }));
  }
  if (s.players === 6) {
    const names = sixmaxPositions(s.session);
    function position(seat: number) {
      if (!names || !Number.isInteger(seat) || !names[seat])
        throw Error("六人桌位置与庄位不符。");
      return names[seat];
    }
    return {
      ...publicState,
      players: 6,
      position: position(s.hero),
      path: history(position),
    };
  }
  const names = s.session?.positions ?? seatNames(2);
  function headsUp(seat: number): PolicyContext["position"] {
    const name = names[seat];
    if (
      s.players !== 2 ||
      names.length !== 2 ||
      (name !== "BB" && name !== "BTN/SB")
    )
      throw Error("单挑位置不符。");
    return name;
  }
  return {
    ...publicState,
    players: 2,
    position: headsUp(s.hero),
    path: history(headsUp),
  };
}

export function noSixmaxReference(context: SixmaxContext): HeroReferenceRange {
  return {
    status: "unavailable",
    approximate: false,
    adjustments: [],
    path: context.path,
    heroPosition: context.position,
    reason: policyReason("native HU tables cannot cover sixmax"),
  };
}
export function policyReason(reason?: string) {
  if (!reason) return undefined;
  const labels: [string, string][] = [
    [
      "no qualified reference sources",
      "本机没有已接纳的标准参考表，或固定来源已不可用。",
    ],
    [
      "no exact symmetric-depth source",
      "当前有效深度或不等筹码状态没有精确匹配的标准表。",
    ],
    [
      "native HU tables cannot cover sixmax",
      "此参考表仅覆盖原生HU，六人桌需要独立来源。",
    ],
    [
      "depth outside reference domain",
      "当前深度超出已有参考域，未套用远距离模板。",
    ],
    [
      "explicit action template required",
      "实际加注尺寸不在标准表中；可主动选择相近尺寸模板，仅作对照。",
    ],
    ["quality-insufficient", "参考节点未达到质量要求，未提供策略结论。"],
    [
      "preflop tables cannot execute postflop",
      "当前引擎尚无合格的翻后理论策略，不能以旧Bot动作代替。",
    ],
    [
      "own combo zero compatible reach",
      "实际手牌在此参考路径下不可达，不能补填参考EV。",
    ],
    ["zero joint-compatible reach", "当前参考路径没有兼容组合，范围不可用。"],
    [
      "actual action not in exact reference menu",
      "实际动作不在精确参考菜单中，没有对该尺寸的EV结论。",
    ],
    [
      "source menu not legal",
      "参考动作菜单不符合实际合法边界，未裁剪或重归一化。",
    ],
    ["uncovered", "当前行动路径或动作未被标准表覆盖。"],
  ];
  return labels.find(([key]) => reason.includes(key))?.[1] ?? reason;
}
export function localizeRange(result: HeroReferenceRange): HeroReferenceRange {
  return {
    ...result,
    reason: policyReason(result.reason),
    adjustments: result.adjustments.map((s) =>
      s
        .replace(
          /actual depth ([^ ]+)BB → reference ([^ ]+)BB/,
          "实际有效深度 $1BB → 参考 $2BB",
        )
        .replace(
          "unequal starting stacks; effective-depth comparison only",
          "双方起始筹码不同，按有效深度作对照",
        )
        .replace(
          /raise-to ([^ ]+)BB → template ([^ ]+)BB/,
          "加注至 $1BB → 模板 $2BB",
        ),
    ),
  };
}
export function standardHeroRange(
  input: ReviewInput,
  sources: HeroReferenceSource[],
  options: HeroReferenceOptions,
): HeroReferenceRange {
  try {
    const context = policyContext(input);
    if (context.players === 6) return noSixmaxReference(context);
    return localizeRange(
      new FixedTablePolicyEngine(sources).range(context, options),
    );
  } catch (error) {
    return {
      status: "unavailable",
      approximate: false,
      adjustments: [],
      path: [],
      reason: policyReason((error as Error).message),
    };
  }
}
