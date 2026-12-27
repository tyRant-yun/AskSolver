import { z } from "zod";

export const topicAxes = {
  street: ["flop", "turn", "river"],
  decision: [
    "unopened",
    "vs-bet",
    "vs-raise",
    "cbet",
    "check-raise",
    "double-barrel",
    "triple-barrel",
    "bluff-catch",
    "thin-value",
    "overbet",
    "vs-overbet",
    "probe",
    "donk",
    "blocker",
    "protection",
  ],
  context: [
    "oop",
    "ip",
    "srp",
    "3bp",
    "4bp",
    "limped",
    "deep",
    "middle",
    "shallow",
  ],
  board: ["dry", "dynamic", "paired", "monotone"],
} as const;
export type TopicAxis = keyof typeof topicAxes;
export type Topic = (typeof topicAxes)[TopicAxis][number];
export const profileTopic = z.enum(
  Object.values(topicAxes).flat() as [Topic, ...Topic[]],
);
export const profileAction = z.enum(["bet", "raise", "check", "call", "fold"]);
export type ProfileAction = z.infer<typeof profileAction>;
const n = z.int().nonnegative();
const probability = z.number().min(0).max(1);
const positive = z.number().positive();
const frequency = z.strictObject({
  action: profileAction,
  opportunities: n.positive(),
  actual: probability,
  reference: probability,
});
const focus = z.strictObject({
  handId: z.uuid(),
  decision: n.max(299),
  lossBb: positive,
});
const trend = z.strictObject({
  size: n.positive(),
  previous: probability,
  recent: probability,
});
const fields = z.strictObject({
  observed: n,
  rated: n,
  errors: n,
  mixed: n,
  close: n,
  deals: n,
  spots: n,
  meanGapBb: z.number().nonnegative().nullable(),
  meanLossBb: positive.nullable(),
  priority: z.number().nonnegative(),
  support: z.enum(["none", "few", "limited", "broader"]),
  frequencies: z.array(frequency).max(5),
  trend: trend.nullable(),
  focus: focus.nullable(),
});
export type ProfileSummary = z.infer<typeof fields>;
export type ProfileGroup = ProfileSummary & { topic: Topic };
function valid(x: ProfileSummary) {
  return (
    x.observed >= x.rated &&
    x.rated >= x.errors + x.mixed + x.close &&
    x.spots <= x.rated &&
    x.deals <= x.rated &&
    (x.errors === 0) === (x.focus === null) &&
    (x.errors === 0) === (x.meanLossBb === null) &&
    (x.rated === 0) === (x.meanGapBb === null) &&
    (x.rated === 0) === (x.support === "none") &&
    (!x.trend || x.trend.size * 2 <= x.rated) &&
    x.frequencies.every((v) => v.opportunities <= x.rated) &&
    new Set(x.frequencies.map((v) => v.action)).size === x.frequencies.length
  );
}
export const playerProfileSchema = z
  .strictObject({
    version: z.literal("player-profile/1"),
    overall: fields.refine(valid),
    groups: z
      .array(fields.extend({ topic: profileTopic }).refine(valid))
      .max(profileTopic.options.length),
    legacyRated: n,
  })
  .refine(
    (p) =>
      new Set(p.groups.map((g) => g.topic)).size === p.groups.length &&
      p.groups.every(
        (g) =>
          g.observed > 0 &&
          g.observed <= p.overall.observed &&
          g.rated <= p.overall.rated,
      ) &&
      (["observed", "rated", "errors"] as const).every(
        (k) =>
          p.groups
            .filter((g) =>
              (topicAxes.street as readonly string[]).includes(g.topic),
            )
            .reduce((s, g) => s + g[k], 0) === p.overall[k],
      ),
  );
export type PlayerProfile = z.infer<typeof playerProfileSchema>;
