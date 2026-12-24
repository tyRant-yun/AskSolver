import { usesTypedPath } from "../../../contracts/solver/model-capabilities";
import type { ProductLocale } from "../../../contracts/product-locale";
import { displayBb } from "../../shared/poker-display";
export type ActionSizeContext = {
  bigBlind?: number;
  potBb: number;
  investedBb: readonly number[];
  actor: 0 | 1 | null;
};

/** Existing product sizing convention: raises are above the call, relative
 * to the pot after calling. All amounts are in the same bb basis. */
export function actionCommitmentContext(context: ActionSizeContext) {
  if (context.actor === null || !Number.isFinite(context.potBb) || context.potBb <= 0) return null;
  const own = context.investedBb[context.actor];
  const other = context.investedBb[1 - context.actor];
  if (![own,other].every(v=>Number.isFinite(v)&&v>=0)) return null;
  const outstandingBb = Math.max(0, other - own);
  return {own,other,outstandingBb,potAfterCallBb:context.potBb+outstandingBb};
}
export function actionSizeNumbers(amountBb:number, context:ActionSizeContext) {
  const ledger=actionCommitmentContext(context);
  if(!ledger || !Number.isFinite(amountBb))return null;
  const addedBb=amountBb-ledger.own;
  const increaseAboveCallBb=addedBb-ledger.outstandingBb;
  if(increaseAboveCallBb<=0)return null;
  return {addedBb,increaseAboveCallBb,relativePotFraction:increaseAboveCallBb/ledger.potAfterCallBb,
    relativePotBasis:ledger.outstandingBb>0?"pot-after-call" as const:"current-pot" as const};
}

/** Raises are measured above the call, against the pot after calling. */
export function actionLabel(action: string, context?: ActionSizeContext, locale: ProductLocale = "zh-CN") {
  const en = locale === "en";
  if (action === "Limp") return "Limp";
  if (action === "AllIn") return en ? "All-in" : "全下";
  if (action === "Check") return en ? "Check" : "过牌";
  if (action === "Fold") return en ? "Fold" : "弃牌";
  if (action === "Call") return en ? "Call" : "跟注";
  const match = /^(Bet|Raise|AllIn)\((\d+)\)$/i.exec(action);
  if (!match) return action;
  const amountBb = Number(match[2]) / (context?.bigBlind ?? 100);
  const kind = match[1].toLowerCase();
  const name = en ? (kind === "allin" ? "All-in to" : kind === "raise" ? "Raise to" : "Bet") :
    kind === "allin" ? "全下至" : kind === "raise" ? "加注至" : "下注至";
  const exact = `${name} ${displayBb(amountBb)} bb`;
  const numbers=context ? actionSizeNumbers(amountBb,context):null;
  if(!numbers)return exact;
  const percent = Math.round(numbers.relativePotFraction * 1000) / 10;
  if (en) return `${exact} · ${percent}% ${numbers.relativePotBasis === "pot-after-call" ? "of pot after call" : "pot"}`;
  return `${exact} · ${percent}%${numbers.relativePotBasis === "pot-after-call" ? "跟注后底池" : "底池"}`;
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
    bigBlind,
    potBb: node.potBb * scale,
    investedBb: node.streetInvestedBb
      ? node.streetInvestedBb.map((v) => v * scale)
      : node.investedBb.map((v) => (v - sunk) * scale),
  };
}
