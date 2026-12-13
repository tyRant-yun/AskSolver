import { usesTypedPath } from "../../../contracts/solver/model-capabilities";
import { displayBb } from "../../shared/poker-display";
export type ActionSizeContext = {
  bigBlind?: number;
  potBb: number;
  investedBb: readonly number[];
  actor: 0 | 1 | null;
};

/** Raises are measured above the call, against the pot after calling. */
export function actionLabel(action: string, context?: ActionSizeContext) {
  if (action === "Limp") return "Limp";
  if (action === "AllIn") return "全下";
  if (action === "Check") return "过牌";
  if (action === "Fold") return "弃牌";
  if (action === "Call") return "跟注";
  const match = /^(Bet|Raise|AllIn)\((\d+)\)$/i.exec(action);
  if (!match) return action;
  const amountBb = Number(match[2]) / (context?.bigBlind ?? 100);
  const kind = match[1].toLowerCase();
  const name =
    kind === "allin" ? "全下至" : kind === "raise" ? "加注至" : "下注至";
  const exact = `${name} ${displayBb(amountBb)} bb`;
  if (!context || context.actor === null || context.potBb <= 0) return exact;
  const own = context.investedBb[context.actor];
  const other = context.investedBb[1 - context.actor];
  if (!Number.isFinite(own) || !Number.isFinite(other)) return exact;
  const call = Math.max(0, other - own);
  const increase = amountBb - own - call;
  if (increase <= 0) return exact;
  const percent = Math.round((increase / (context.potBb + call)) * 1000) / 10;
  return `${exact} · ${percent}%${call > 0 ? "跟注后底池" : "底池"}`;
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
