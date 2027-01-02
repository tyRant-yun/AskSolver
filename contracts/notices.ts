import { z } from "zod";
import { noticeTopic } from "./notice-audience.ts";

// Bounded protocol. All remotely supplied text is rendered as plain text.
const id = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/);
const integer = z.number().int().min(1).max(999_999_999);
const time = z.iso.datetime({ precision: 0 });
export const defaultNoticeValidityDays = 180;
export const maxNoticeValidityDays = 365;
export const officialNoticeUrl =
  "https://tyrant-yun.github.io/AskSolver/notices/v1/feed.json";
export const noticeDigest = z.string().regex(/^[a-f0-9]{64}$/);
export const releaseVersion = z
  .string()
  .regex(/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/);
const plain = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine(
      (s) =>
        !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(
          s,
        ) && !/(?:https?:\/\/|mailto:|www\.|<\/?[a-z][^>]*>|\]\(|```)/i.test(s),
    );
const translation = z.strictObject({ title: plain(100), summary: plain(1200) });
const language = z.strictObject({ en: translation, "zh-CN": translation });
export const notice = z
  .strictObject({
    id,
    revision: integer,
    category: z.enum(["product", "compatibility", "security"]),
    severity: z.enum(["info", "important"]),
    status: z.enum(["active", "withdrawn"]),
    minVersion: releaseVersion.optional(),
    maxVersion: releaseVersion.optional(),
    platforms: z
      .array(z.enum(["win32", "linux", "darwin"]))
      .min(1)
      .max(3),
    channels: z
      .array(z.enum(["stable", "preview"]))
      .min(1)
      .max(2),
    publishedAt: time,
    expiresAt: time,
    text: language,
  })
  .refine(
    (n) => {
      const topic = noticeTopic(n.id);
      return !!topic && (topic !== "recall" || n.severity === "important");
    },
    { message: "Invalid notice audience or recall severity" },
  );
export const noticeFeed = z.strictObject({
  protocol: z.literal("asksolver.notice/1"),
  generation: integer,
  issuedAt: time,
  validUntil: time,
  notices: z.array(notice).max(30),
  // Production requires the signed cumulative ledger; old local fixtures
  // remain useful, but cannot be published or accepted with production pins.
  publication: z
    .strictObject({
      audience: z.literal(officialNoticeUrl),
      genesisDigest: noticeDigest.nullable(),
      previousDigest: noticeDigest.nullable(),
      lifetimeIds: z.array(id).max(4000),
    })
    .optional(),
});
export const noticeEnvelope = z.strictObject({
  keyId: id,
  payload: z.string().min(4).max(196608),
  signature: z.string().min(4).max(2048),
});
export type NoticeFeed = z.infer<typeof noticeFeed>;
export type Notice = z.infer<typeof notice>;
export const remoteNotice = notice.safeExtend({ read: z.boolean(), startupSeen: z.boolean().optional() });
export const localNotice = z.strictObject({
  source: z.enum(["solver", "research", "cpu", "gpu"]),
  id: z.string().min(1).max(120),
  status: z.enum([
    "completed",
    "saved",
    "recovery",
    "succeeded",
    "failed",
    "interrupted",
    "cancelled",
  ]),
  read: z.boolean(),
});
export const noticeCommand = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("get") }),
  z.strictObject({ op: z.literal("refresh") }),
  z.strictObject({ op: z.literal("setEnabled"), enabled: z.boolean() }),
  z.strictObject({ op: z.literal("markRead"), id, revision: integer }),
  z.strictObject({ op: z.literal("markPrompted"), notices: z.array(z.strictObject({id, revision:integer})).max(30) }),
  z.strictObject({
    op: z.literal("markLocalRead"),
    source: localNotice.shape.source,
    id: localNotice.shape.id,
    status: localNotice.shape.status,
  }),
]);
export const noticeResponse = z.strictObject({
  enabled: z.boolean(),
  configured: z.boolean(),
  status: z.enum([
    "unconfigured",
    "disabled",
    "empty",
    "fresh",
    "stale",
    "offline",
    "rejected",
    "trust-blocked",
    "busy",
  ]),
  checkedAt: z.number().int().nonnegative().nullable(),
  remote: z.array(remoteNotice).max(30),
  history: z.array(remoteNotice).max(30),
  local: z.array(localNotice).max(40),
});
export type LocalNotice = z.infer<typeof localNotice>;
export type NoticeResponse = z.infer<typeof noticeResponse>;
export type NoticeCommand = z.infer<typeof noticeCommand>;
export const noticePath = "/api/product/notices/v1";
