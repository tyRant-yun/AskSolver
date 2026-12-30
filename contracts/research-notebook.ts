import {readingArchive} from "./research-recall.ts";
import {researchGrant} from "./research-grant.ts";
import {lineNote} from "./research-study-note.ts";
import { z } from "zod";
import { researchLesson } from "./research-lesson.ts";
import { researchPresentation } from "./research-presentation.ts";
import {
  exchange,
  taskState,
  visuals,
  cardSelection,
  researchTrace,
} from "./research-agent.ts";
export const savedTurn = exchange
  .extend({
    selection: cardSelection.optional(),
    source: z.string().max(180),
    snapshot: z.string().max(300),
    location: z.string().max(1200).optional(),
    steps: z.array(z.string().max(100)).max(30),
    task: taskState.optional(),
    lineNote:lineNote.optional(),
    archive:readingArchive.optional(),
    originAccess:researchGrant.shape.read.optional(),
    trace: researchTrace.optional(),
    presentation: researchPresentation.optional(),
    lesson: researchLesson.optional(),
    visuals: visuals.optional(),
    explanation: z.string().max(16000).optional(),
  })
  .strict();
export const conversation = z.strictObject({
  id: z.uuid(),
  title: z.string().trim().min(1).max(100),
  updated: z.number().int().nonnegative(),
  turns: z.array(savedTurn).max(300),
});
export const notebook = z.strictObject({
  revision: z.number().int().nonnegative(),
  memory: z.string().max(3000),
  useMemory: z.boolean(),
  grant: researchGrant.optional(),
  chats: z.array(conversation).max(80),
});
export type Notebook = z.infer<typeof notebook>;
export type Conversation = z.infer<typeof conversation>;
export type SavedTurn = z.infer<typeof savedTurn>;
