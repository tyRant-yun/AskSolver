import { z } from "zod";
import { createHash, createPublicKey } from "node:crypto";
import configured from "./notice-production.json" with { type: "json" };
import {
  noticeDigest,
  officialNoticeUrl,
  type NoticeFeed,
} from "../contracts/notices.ts";

const ids = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/);
const keys = z
  .record(ids, z.string().min(1).max(8192))
  .refine((x) => Object.keys(x).length <= 4);
const reviewed = z.string().min(12).max(160);
export const productionPolicySchema = z.discriminatedUnion("stage", [
  z.strictObject({
    stage: z.literal("disabled"),
    keys: keys.refine((x) => Object.keys(x).length === 0),
  }),
  z.strictObject({
    stage: z.literal("genesis"),
    keys: keys.refine((x) => Object.keys(x).length === 1),
    review: reviewed,
    updateSpkiSha256: noticeDigest,
  }),
  z.strictObject({
    stage: z.literal("active"),
    keys: keys.refine((x) => Object.keys(x).length > 0),
    review: reviewed,
    updateSpkiSha256: noticeDigest,
    genesisDigest: noticeDigest,
  }),
]);
export type NoticeProductionPolicy = z.infer<typeof productionPolicySchema>;
export function checkedPolicy(raw: unknown): NoticeProductionPolicy {
  const policy = productionPolicySchema.parse(raw);
  for (const pem of Object.values(policy.keys)) {
    if (!pem.startsWith("-----BEGIN PUBLIC KEY-----"))
      throw Error("Only public SPKI pins may be committed");
    const key = createPublicKey(pem);
    if (
      key.asymmetricKeyType !== "rsa" ||
      (key.asymmetricKeyDetails?.modulusLength ?? 0) < 3072
    )
      throw Error("Notice pin requires RSA >=3072 bits");
    if (
      policy.stage !== "disabled" &&
      spkiDigest(pem) === policy.updateSpkiSha256
    )
      throw Error(
        "Notice public pin must be distinct from reviewed update SPKI",
      );
  }
  return policy;
}
export const productionPolicy = checkedPolicy(configured);
export function spkiDigest(pem: string) {
  return createHash("sha256")
    .update(createPublicKey(pem).export({ type: "spki", format: "der" }))
    .digest("hex");
}
export function publicationShape(feed: NoticeFeed) {
  const p = feed.publication;
  if (!p) return;
  if (
    JSON.stringify(p.lifetimeIds) !==
    JSON.stringify([...new Set(p.lifetimeIds)].sort())
  )
    throw Error("Lifetime IDs must be unique and sorted");
  if (feed.notices.some((n) => !p.lifetimeIds.includes(n.id)))
    throw Error("Notice missing from signed lifetime ledger");
  if (feed.generation === 1) {
    if (
      p.previousDigest !== null ||
      p.genesisDigest !== null ||
      p.lifetimeIds.length ||
      feed.notices.length
    )
      throw Error("GENESIS must be generation 1 with empty notices and ledger");
  } else if (!p.previousDigest || !p.genesisDigest)
    throw Error("Successor must bind predecessor and genesis digests");
}
export type PublicationIdentity = { feed: NoticeFeed; digest: string };
export function assertPublicationAnchor(
  x: PublicationIdentity,
  genesisDigest: string,
) {
  publicationShape(x.feed);
  const p = x.feed.publication;
  if (
    !p ||
    (x.feed.generation === 1
      ? x.digest !== genesisDigest
      : p.genesisDigest !== genesisDigest)
  )
    throw Error("Unknown notice publication genesis");
}
export function buildPublication(
  feed: NoticeFeed,
  previous?: PublicationIdentity,
): NoticeFeed {
  if (feed.publication)
    throw Error(
      "Author must not supply publication metadata; it is derived from actual predecessor",
    );
  if (!previous) {
    if (feed.generation !== 1 || feed.notices.length)
      throw Error("GENESIS only: generation 1 empty feed");
    return {
      ...feed,
      publication: {
        audience: officialNoticeUrl,
        genesisDigest: null,
        previousDigest: null,
        lifetimeIds: [],
      },
    };
  }
  const p = previous.feed.publication;
  if (!p) throw Error("Predecessor lacks authenticated lifetime IDs");
  return {
    ...feed,
    publication: {
      audience: officialNoticeUrl,
      genesisDigest:
        previous.feed.generation === 1 ? previous.digest : p.genesisDigest,
      previousDigest: previous.digest,
      lifetimeIds: [
        ...new Set([...p.lifetimeIds, ...feed.notices.map((n) => n.id)]),
      ].sort(),
    },
  };
}
export function validatePublicationTransition(
  previous: PublicationIdentity,
  next: PublicationIdentity,
  exact: boolean,
) {
  const a = previous.feed.publication,
    b = next.feed.publication;
  if (!a || !b) throw Error("Signed publication ledger required");
  const genesis =
    previous.feed.generation === 1 ? previous.digest : a.genesisDigest!;
  assertPublicationAnchor(next, genesis);
  const consecutive = next.feed.generation === previous.feed.generation + 1;
  if ((exact || consecutive) && b.previousDigest !== previous.digest)
    throw Error("Notice predecessor digest mismatch");
  if (a.lifetimeIds.some((id) => !b.lifetimeIds.includes(id)))
    throw Error("Lifetime ID history cannot shrink");
  if (
    exact &&
    JSON.stringify(b.lifetimeIds) !==
      JSON.stringify(
        [
          ...new Set([...a.lifetimeIds, ...next.feed.notices.map((n) => n.id)]),
        ].sort(),
      )
  )
    throw Error("Lifetime ID ledger must be the exact cumulative union");
}
