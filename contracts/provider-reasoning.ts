/** Known model capabilities, not inferred from user-supplied model-name prefixes.
 * Sources: DeepSeek thinking mode; OpenAI reasoning, model and Responses migration guides.
 * Update this allowlist explicitly when another model/protocol is verified. */
import { z } from "zod";

export const reasoningEffort = z.enum([
  "default",
  "none",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
]);
export type ReasoningEffort = z.infer<typeof reasoningEffort>;
export type ReasoningSelection = {
  provider: "openai" | "deepseek" | "compatible";
  model: string;
  reasoning?: ReasoningEffort;
  maxOutputTokens?: number;
};

const deepseekModels = new Set([
  "deepseek-v4-pro",
  "deepseek-v4-flash",
  "deepseek-flash",
  "deepseek-v4-pro-0813",
  "deepseek-v4.1-flash-1017",
  "deepseek-v4.1-flash-1214",
]);
const ordinary = ["none", "low", "medium", "high", "xhigh"] as const;
const astra = ["low", "medium", "high", "xhigh"] as const;
const broadOpenAI = ["low", "medium", "high"] as const;
const openaiModels: Readonly<Record<string, readonly ReasoningEffort[]>> = {
  "gpt-6.1-terra": [...ordinary, "max"],
  "gpt-6-luna": [...ordinary, "max"],
  "gpt-6.3-astra": [...astra, "max"],
  "gpt-6.2-astra": astra,
  "gpt-6.2-sol": astra,
  "gpt-6-astra": astra,
  "gpt-6.1-sol": broadOpenAI,
  "gpt-5.5": ordinary,
  "gpt-5.5-2026-04-23": ordinary,
  "gpt-5.4": ordinary,
  "gpt-5.4-2026-03-05": ordinary,
  "gpt-5.4-mini": ordinary,
  "gpt-5.4-mini-2026-03-17": ordinary,
  "gpt-5.2": ordinary,
  "gpt-5.2-2025-12-11": ordinary,
};
// These models are documented as requiring Responses for tool calling.
const responsesOnly = new Set([
  "gpt-6.1-terra",
  "gpt-6-luna",
  "gpt-6.3-astra",
  "gpt-6.2-astra",
  "gpt-6.2-sol",
  "gpt-6-astra",
  "gpt-6.1-sol",
]);

export function reasoningChoices(
  config: ReasoningSelection,
): readonly ReasoningEffort[] {
  const model = config.model.trim();
  if (config.provider === "deepseek")
    return deepseekModels.has(model)
      ? ["default", "none", "low", "high", "max"]
      : [];
  if (config.provider === "compatible") return ["low", "medium", "high"];
  return Object.hasOwn(openaiModels, model)
    ? ["default", ...openaiModels[model]]
    : [];
}

export function reasoningValid(config: ReasoningSelection) {
  return (
    config.reasoning === undefined ||
    reasoningChoices(config).includes(config.reasoning)
  );
}

export function reasoningLabel(config: ReasoningSelection) {
  if (config.reasoning === undefined)
    return config.provider === "deepseek"
      ? "兼容模式 · 不启用思考"
      : "兼容模式 · 沿用原协议";
  if (config.reasoning === "default") return "模型默认";
  return {
    none: "关闭",
    minimal: "最低",
    low: "低",
    medium: "中",
    high: "高",
    xhigh: "极高",
    max: "最大",
  }[config.reasoning];
}

export function requiresExplicitOpenAITransport(config: ReasoningSelection) {
  return (
    config.provider === "openai" &&
    config.reasoning === undefined &&
    responsesOnly.has(config.model.trim())
  );
}

export function reasoningTransport(
  config: ReasoningSelection,
): "chat" | "responses" {
  return config.provider === "openai" && config.reasoning !== undefined
    ? "responses"
    : "chat";
}

export function isDeepSeekThinking(config: ReasoningSelection) {
  return (
    config.provider === "deepseek" &&
    config.reasoning !== undefined &&
    config.reasoning !== "none"
  );
}

/** Local admissible choices, not the provider's maximum model output. Exact
 * known model/provider tuples only; compatible gateways need not support high caps.
 * See OpenAI reasoning guide/model pages and DeepSeek official pricing/model table. */
export function outputTokenChoices(config: ReasoningSelection): readonly number[] {
  const model = config.model.trim();
  const known = config.provider === "deepseek" && deepseekModels.has(model) ||
    config.provider === "openai" && reasoningTransport(config) === "responses" && Object.hasOwn(openaiModels, model);
  return known ? [2048, 4096, 8192, 16384, 24576] : [2048, 4096, 8192];
}
export function outputTokensValid(config: ReasoningSelection) {
  return config.maxOutputTokens === undefined || outputTokenChoices(config).includes(config.maxOutputTokens);
}

export function reasoningBudget(config: ReasoningSelection, probe = false) {
  const enabled =
    isDeepSeekThinking(config) ||
    reasoningTransport(config) === "responses" ||
    (config.provider === "compatible" && config.reasoning !== undefined);
  const deep =
    enabled &&
    ["default", "high", "xhigh", "max"].includes(config.reasoning ?? "");
  const max = enabled && ["xhigh", "max"].includes(config.reasoning ?? "");
  return {
    outputTokens: probe
      ? enabled
        ? deep
          ? 2048
          : 1024
        : 128
      : config.maxOutputTokens ?? (max
        ? 24576
        : deep
          ? 16384
          : 8192),
    requestMs: probe
      ? enabled
        ? 60000
        : 15000
      : max
        ? 240000
        : deep
          ? 180000
          : 90000,
    turnMs: enabled ? 480000 : 360000,
  };
}
