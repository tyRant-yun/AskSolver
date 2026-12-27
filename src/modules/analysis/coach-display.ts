import { resultFrequency as strategy, resultEv as ev } from "./result-display";
import {
  formatProbability as probability,
  getProbabilityUnit,
} from "./probability-display";

type Value = number | null | undefined;
// A rounded 100% would erase the other side of a small but real mix.
// Keep the usual precision everywhere that it still distinguishes a mix.
function preserveMix(p: Value, shown: string, unit: "%" | "‰") {
  const scale = unit === "%" ? 100 : 1000;
  if (p == null || p <= 0 || p >= 1 || Number.parseFloat(shown) !== scale)
    return shown;
  const fine = Number((p * scale).toFixed(5));
  return (
    (fine === scale ? ">" + (scale - 0.00001).toFixed(5) : String(fine)) + unit
  );
}
export function resultFrequency(p: Value, digits?: number) {
  return preserveMix(p, strategy(p, digits), "%");
}
export function formatProbability(p: Value) {
  return preserveMix(p, probability(p), getProbabilityUnit());
}
export function resultEv(value: Value, digits?: number, unit = "") {
  if (value != null && value !== 0 && Math.abs(value) < 0.01)
    return Number(value.toPrecision(5)) + unit;
  return ev(value, digits, unit);
}
