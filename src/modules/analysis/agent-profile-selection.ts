import type { ProfileList } from "../../../contracts/agent-profiles";
import type { AgentConfig } from "../../../contracts/research-agent";

// Keep provider credentials in the vault. Carry every visible saved budget
// field, including 0 tool rounds, into the selected chat configuration.
export function agentConfigFromSavedProfile(item:ProfileList["items"][number]):AgentConfig{
  return {
    profileId:item.id,provider:item.provider,model:item.model,endpoint:item.endpoint,reasoning:item.reasoning,
    researchBudget:item.researchBudget,maxOutputTokens:item.maxOutputTokens,maxModelRequests:item.maxModelRequests,
    maxToolRounds:item.maxToolRounds,key:"",
    ...(item.compatibleStream&&{compatibleStream:item.compatibleStream}),
    ...(item.researchMode && {researchMode:item.researchMode}),
    ...(item.prices&&{prices:item.prices}),
  };
}
