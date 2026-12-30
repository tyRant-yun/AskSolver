import { outputTokensValid, reasoningChoices } from "../../../contracts/provider-reasoning";
import type { AgentConfig } from "../../../contracts/research-agent";

// Local suggestions only. Never send a key to a model discovery service.
export const modelPresets = {
  openai: [
    ["gpt-6.1-terra", "GPT-6.1 Terra"],
    ["gpt-6-luna", "GPT-6 Luna"],
    ["gpt-6.3-astra", "GPT-6.3 Astra"],
    ["gpt-6.2-astra", "GPT-6.2 Astra"],
    ["gpt-6.2-sol", "GPT-6.2 Sol"],
    ["gpt-6.1-sol", "GPT-6.1 Sol"],
    ["gpt-5.5", "GPT-5.5"],
    ["gpt-5.4-mini", "GPT-5.4 mini"],
  ],
  deepseek: [
    ["deepseek-v4-flash", "DeepSeek V4 Flash"],
    ["deepseek-v4-pro", "DeepSeek V4 Pro"],
  ],
  compatible: [],
} as const;

export function chooseModel(config: AgentConfig, model: string, preset: boolean, saved: boolean): AgentConfig {
  const next = { ...config, model };
  if (preset && !saved && config.provider !== "compatible" && !config.researchMode)
    next.researchMode = "verified";
  const choices = reasoningChoices(next);
  if (next.reasoning && !choices.includes(next.reasoning))
    next.reasoning = undefined;
  if (preset && next.provider === "openai" && !next.reasoning && choices.includes("default"))
    next.reasoning = "default";
  if (!saved && !next.reasoning && next.provider === "deepseek" &&
      !reasoningChoices(config).length && choices.includes("high"))
    next.reasoning = "high";
  if (!outputTokensValid(next)) next.maxOutputTokens = undefined;
  return next;
}
