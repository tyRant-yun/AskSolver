import { z } from "zod";
import { researchFocus } from "../../../contracts/research.ts";

// A UI confirmation is only meaningful for this exact completed attempt.
// Temporary chats receive an in-memory attempt, never a persisted ticket.
export const approvalScope = z
  .strictObject({
    turn: z.uuid(),
    conversation: z.uuid().optional(),
    attempt: z.uuid().optional(),
    focus: researchFocus.nullable(),
  })
  .refine((s) => !!s.conversation === !!s.attempt);
export type ApprovalScope = z.infer<typeof approvalScope>;
