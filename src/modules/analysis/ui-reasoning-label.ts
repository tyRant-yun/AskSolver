import { reasoningLabel } from "../../../contracts/provider-reasoning";
import { getProductLocale } from "../../i18n/product-locale";

const levels = {
  default: "Model default",
  none: "Off",
  minimal: "Minimal",
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra high",
  max: "Maximum",
} as const;
export function uiReasoningLabel(config: Parameters<typeof reasoningLabel>[0]) {
  if (getProductLocale() !== "en") return reasoningLabel(config);
  return config.reasoning === undefined
    ? config.provider === "deepseek"
      ? "Compatibility · reasoning off"
      : "Compatibility · original protocol"
    : levels[config.reasoning];
}
