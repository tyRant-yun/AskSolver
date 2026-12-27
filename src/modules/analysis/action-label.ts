import { usesTypedPath } from "../../../contracts/solver/model-capabilities";
import {
  matchRaiseSize,
  type RaiseMenu,
} from "../../../contracts/solver/raise-sizing";
import type { ProductLocale } from "../../../contracts/product-locale";
import { displayBb } from "../../shared/poker-display";
export type ActionSizeContext = {
  bigBlind?: number;
  potBb: number;
  investedBb: readonly number[];
  actor: 0 | 1 | null;
  raiseMenu?: RaiseMenu;
};

/** Existing product sizing convention: raises are above the call, relative
 * to the pot after calling. All amounts are in the same bb basis. */
export function actionCommitmentContext(context: ActionSizeContext) {
  if (
    context.actor === null ||
    !Number.isFinite(context.potBb) ||
    context.potBb <= 0
  )
    return null;
  const own = context.investedBb[context.actor];
  const other = context.investedBb[1 - context.actor];
  if (![own, other].every((v) => Number.isFinite(v) && v >= 0)) return null;
  const outstandingBb = Math.max(0, other - own);
  return {
    own,
    other,
    outstandingBb,
    potAfterCallBb: context.potBb + outstandingBb,
  };
}
export function actionSizeNumbers(
  amountBb: number,
  context: ActionSizeContext,
) {
  const ledger = actionCommitmentContext(context);
  if (!ledger || !Number.isFinite(amountBb)) return null;
  const addedBb = amountBb - ledger.own;
  const increaseAboveCallBb = addedBb - ledger.outstandingBb;
  if (increaseAboveCallBb <= 0) return null;
  // Raise-to uses the opponent's total on this street, not the outstanding call.
  const raiseToMultiple =
    ledger.outstandingBb > 0 ? amountBb / ledger.other : null;
  return {
    addedBb,
    increaseAboveCallBb,
    raiseToMultiple,
    relativePotFraction: increaseAboveCallBb / ledger.potAfterCallBb,
    relativePotBasis:
      ledger.outstandingBb > 0
        ? ("pot-after-call" as const)
        : ("current-pot" as const),
  };
}

type ActionPresentation = {
  name: string;
  label: string;
  size?: string;
  compactSize?: string;
  raise?: boolean;
};

const plain = (name: string): ActionPresentation => ({ name, label: name });

/** Preserve the original unit only if the frozen menu uniquely explains
 * the physical action. Compact controls must not parse a translated label. */
export function actionPresentation(
  action: string,
  context?: ActionSizeContext,
  locale: ProductLocale = "zh-CN",
): ActionPresentation {
  const en = locale === "en";
  if (action === "AllIn") return plain(en ? "All-in" : "全下");
  if (action === "Check") return plain(en ? "Check" : "过牌");
  if (action === "Fold") return plain(en ? "Fold" : "弃牌");
  if (action === "Call") return plain(en ? "Call" : "跟注");
  const match = /^(Bet|Raise|AllIn)\((\d+)\)$/i.exec(action);
  if (!match) return plain(action);
  const blind = context?.bigBlind ?? 100;
  const amountBb = Number(match[2]) / blind;
  const kind = match[1].toLowerCase();
  const name = en
    ? kind === "allin"
      ? "All-in to"
      : kind === "raise"
        ? "Raise to"
        : "Bet"
    : kind === "allin"
      ? "全下至"
      : kind === "raise"
        ? "加注至"
        : "下注至";
  const exact = `${name} ${displayBb(amountBb)} bb`;
  const numbers = context ? actionSizeNumbers(amountBb, context) : null;
  if (!numbers || !context) return plain(exact);
  const percent = Math.round(numbers.relativePotFraction * 1000) / 10;
  const basis = numbers.relativePotBasis === "pot-after-call";
  if ((kind === "raise" && !basis) || (kind === "bet" && basis))
    return plain(exact);
  const suffix = en
    ? basis
      ? " of pot after call"
      : " pot"
    : basis
      ? "跟注后底池"
      : "底池";
  const approximate =
    basis && Math.abs(numbers.relativePotFraction * 100 - percent) > 1e-9;
  const pct = percent === 0 ? "<0.1%" : `${approximate ? "≈" : ""}${percent}%`;
  const fraction = pct + suffix;
  const multiple = numbers.raiseToMultiple;
  if (kind === "bet" || multiple === null)
    return {
      name: exact,
      label: `${exact} · ${fraction}`,
      size: fraction,
      compactSize: pct,
    };
  const rounded = Math.round(multiple * 100) / 100;
  const approx = Math.abs(multiple - rounded) > 1e-9 ? "≈" : "";
  const times = rounded === 1 ? ">1×" : `${approx}${rounded}×`;
  const ledger = actionCommitmentContext(context)!;
  const chips = (bb: number) => {
    const value = bb * blind;
    return Math.abs(value - Math.round(value)) < 1e-6 ? Math.round(value) : NaN;
  };
  const source =
    context.raiseMenu &&
    matchRaiseSize(
      context.raiseMenu,
      chips(ledger.other),
      chips(ledger.potAfterCallBb),
      Number(match[2]),
      kind === "allin",
    );
  const actual = `${times} · ${fraction}`;
  if (!source)
    return {
      name: exact,
      label: `${exact} · ${actual}`,
      raise: true,
      size: `${times} / ${fraction}`,
      compactSize: `${times} / ${pct}`,
    };
  const isPct = source.size.unit === "%";
  const token = isPct
    ? `${source.size.units / 100}%`
    : `${source.size.units / 10000}×`;
  const original = token + (isPct ? suffix : "");
  const note = source.capped
    ? en
      ? "stack capped"
      : "后手封顶"
    : source.rounded
      ? en
        ? "rounded"
        : "已取整"
      : "";
  const description = note
    ? `${en ? "Input " : "输入 "}${original} (${note}) · ${actual}`
    : `${original} · ${isPct ? times : fraction}`;
  return {
    name: exact,
    label: `${exact} · ${description}`,
    raise: true,
    size: source.capped ? `${token} → ${note}` : original,
    compactSize: source.capped ? `${token}→${en ? "jam" : "全下"}` : token,
  };
}

export function actionLabel(
  action: string,
  context?: ActionSizeContext,
  locale: ProductLocale = "zh-CN",
) {
  return actionPresentation(action, context, locale).label;
}

/** Convert the same native ledger to the current hand's BB for nodes and reports. */
export function nodeActionSizeContext(
  model: string | undefined,
  node: Omit<ActionSizeContext, "bigBlind"> & {
    streetInvestedBb?: readonly number[];
  },
  bigBlind = 100,
): ActionSizeContext {
  const sunk =
    usesTypedPath(model) &&
    ![
      "native-postflop-paged/7",
      "native-general-postflop-paged/8",
      "native-compressed-postflop-paged/9",
    ].includes(model ?? "")
      ? Math.min(...node.investedBb)
      : 0;
  const scale = 100 / bigBlind;
  return {
    actor: node.actor,
    raiseMenu: node.raiseMenu,
    bigBlind,
    potBb: node.potBb * scale,
    investedBb: node.streetInvestedBb
      ? node.streetInvestedBb.map((v) => v * scale)
      : node.investedBb.map((v) => (v - sunk) * scale),
  };
}
