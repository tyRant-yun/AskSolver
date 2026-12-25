import { formatStrategyProbability } from "./probability-display";
// Rendering only. Do not apply the display threshold to weights, actions or solver inputs.
type Reading = number | null | undefined;

function label(value: number, digits?: number) {
  const magnitude = Math.abs(value);
  if (magnitude < 0.01) value = 0;
  if (digits === undefined) return String(Number(value.toFixed(3)));
  // Keep 0.01–0.09 visible even in compact, one-decimal percentage columns.
  return value && magnitude < 0.1 && digits === 1
    ? value.toFixed(2)
    : value.toFixed(digits);
}

export function resultEv(value: Reading, digits?: number, unit = "") {
  return value == null || !Number.isFinite(value)
    ? "—"
    : label(value, digits) + unit;
}

export function resultFrequency(value: Reading, digits?: number) {
  return formatStrategyProbability(value,{digits});
}

export const formatNodePercent = (value: Reading) => resultFrequency(value, 1);
export const formatNodeEv = (value: Reading) => resultEv(value, 2, " bb");
