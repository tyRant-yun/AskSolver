import { z } from "zod";
import { studyDigest } from "./solver/offline-study.ts";

const mode = z.enum(["ready", "backup", "offline"]);
export const recentPath = "/api/research/recent-v1";
export const recentCommand = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("list") }),
  z.strictObject({ op: z.literal("forget"), digest: studyDigest }),
]);
export type RecentCommand = z.infer<typeof recentCommand>;
const item = z.strictObject({
  digest: studyDigest,
  at: z.number().int().positive().safe(),
});
export const recentFrame = z.strictObject({
  id: z.string().regex(/^[0-9a-f]{32}$/),
  action: z.literal("recent"),
  mode,
  entries: z.array(item).max(12),
});
export type RecentFrame = z.infer<typeof recentFrame>;
export const recentResponse = z.strictObject({
  mode,
  entries: z.array(item.extend({ title: z.string().min(1).max(100) })).max(12),
});
export type RecentResponse = z.infer<typeof recentResponse>;
