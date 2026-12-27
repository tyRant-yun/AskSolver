import { formatStrategyProbability } from "../probability-display";

// Keep entered percentages distinguishable even when the strategy display
// would round e.g. 55.251% to 55.25%. Never round the value sent to Core.
const precise = new Intl.NumberFormat("en-US", {
  style: "percent", maximumSignificantDigits: 15, useGrouping: false,
});

export function lockRate(value: number | null | undefined, detail = false) {
  if (value == null || !Number.isFinite(value) || value < 0 || value > 1) return "—";
  return detail ? precise.format(value) : formatStrategyProbability(value);
}

export function shiftedRate(rate: number | null | undefined, delta: string) {
  if (rate == null || !delta.trim() || !Number.isFinite(Number(delta))) return null;
  const target = rate + Number(delta) / 100;
  // Match the Core feasibility tolerance at the 0% and 100% endpoints.
  return target < -1e-12 || target > 1 + 1e-12 ? target : Math.min(1, Math.max(0, target));
}
