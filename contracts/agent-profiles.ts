import { z } from "zod";
import { agentConfig } from "./research-agent.ts";

export const profileName = z.string().trim().max(48);

// Allow-list the fields that can cross back to the webview. A saved key
// never has a placeholder value that could be submitted as a new credential.
export const profileList = z.strictObject({
  available: z.boolean(),
  defaultId: z.uuid().nullable(),
  items: z.array(
    z.strictObject({
      id: z.uuid(),
      name: profileName,
      provider: agentConfig.shape.provider,
      model: agentConfig.shape.model,
      endpoint: agentConfig.shape.endpoint,
      reasoning: agentConfig.shape.reasoning,
      researchBudget: agentConfig.shape.researchBudget,
      researchMode: agentConfig.shape.researchMode,
      maxOutputTokens: agentConfig.shape.maxOutputTokens,
      maxModelRequests: agentConfig.shape.maxModelRequests,
      maxToolRounds: agentConfig.shape.maxToolRounds,
      compatibleStream: agentConfig.shape.compatibleStream,
      prices: agentConfig.shape.prices,
      hasKey: z.boolean(),
    }),
  ),
});
export const observedCapabilities=z.strictObject({
 stream:z.boolean(),tool:z.boolean(),usage:z.boolean(),cache:z.boolean()
});
export type ProfileList = z.infer<typeof profileList>;
