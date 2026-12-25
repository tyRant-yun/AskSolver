import type { AgentConfig } from "../../../contracts/research-agent";
import { outputTokenChoices,reasoningBudget } from "../../../contracts/provider-reasoning";
import { researchBudgetLimits } from "../../../contracts/research-budget";

export function budgetSettingsReadout(config:AgentConfig){
  const outputChoices=outputTokenChoices(config);
  const unsupportedOutput=config.maxOutputTokens!==undefined&&!outputChoices.includes(config.maxOutputTokens);
  const defaults=researchBudgetLimits[config.researchBudget==="auto"?"deep":config.researchBudget??"legacy"];
  const requests=config.maxModelRequests??defaults.requests;
  const toolRounds=Math.min(config.maxToolRounds??requests-1,requests-1);
  return {
    outputChoices,unsupportedOutput,requests,toolRounds,
    autoRoute:config.researchBudget==="auto"&&config.maxModelRequests===undefined,
    output:unsupportedOutput?null:reasoningBudget(config).outputTokens,
    configured:config.maxOutputTokens!==undefined||config.maxModelRequests!==undefined||config.maxToolRounds!==undefined,
  };
}
