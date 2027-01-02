import { createPrivateKey, createPublicKey, sign } from "node:crypto";
import {
  noticeFeed,
  defaultNoticeValidityDays,
  maxNoticeValidityDays,
  notice,
  type NoticeFeed,
  type Notice,
} from "../contracts/notices.ts";
import {
  feedUrl,
  verifyNoticeWire,
  validateNoticeTransition,
  type NoticeOptions,
} from "../runtime/notices.ts";
import {
  productionPolicy,
  assertPublicationAnchor,
  buildPublication,
  validatePublicationTransition,
  type NoticeProductionPolicy,
} from "../runtime/notice-publication.ts";

const branchRef =
  "https://api.github.com/repos/tyRant-yun/AskSolver/git/ref/heads/gh-pages";
const github = "https://api.github.com/repos/tyRant-yun/AskSolver";
const path = "notices/v1/feed.json";
const MAX = 208 * 1024;
export type Verified = ReturnType<typeof verifyNoticeWire>;
export type Deployed =
  | { kind: "absent"; branchHead: string }
  | { kind: "present"; branchHead: string; wire: string; verified: Verified };
type Fetcher = typeof fetch;
async function get(url: string, fetcher: Fetcher, max = MAX) {
  const r = await fetcher(url, {
    redirect: "error",
    cache: "no-store",
    credentials: "omit",
    signal: AbortSignal.timeout(10000),
    headers: {
      Accept: url.startsWith(github)
        ? "application/vnd.github+json"
        : "application/json",
    },
  });
  if (r.status === 404) return null;
  if (
    r.status !== 200 ||
    !r.body ||
    Number(r.headers.get("content-length") ?? 0) > max
  )
    throw Error("Official notice publication evidence unavailable");
  const rd = r.body.getReader(),
    chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const next = await rd.read();
      if (next.done) break;
      size += next.value.length;
      if (size > max)
        throw Error("Official notice publication evidence too large");
      chunks.push(next.value);
    }
  } finally {
    await rd.cancel().catch(() => {});
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(
    Buffer.concat(chunks),
  );
}
// No arguments from the CLI can change these URLs. The injectable fetcher is
// solely for offline deterministic testing of the actual publication protocol.
export async function observeDeployed(
  policy: NoticeProductionPolicy,
  fetcher: Fetcher = fetch,
): Promise<Deployed> {
  const branch = await get(branchRef, fetcher, 8192);
  if (!branch) throw Error("Official gh-pages branch evidence missing");
  const tip = JSON.parse(branch);
  const branchHead: unknown = tip?.object?.sha;
  if (
    tip?.ref !== "refs/heads/gh-pages" ||
    tip?.object?.type !== "commit" ||
    typeof branchHead !== "string" ||
    !/^[a-f0-9]{40}$/.test(branchHead)
  )
    throw Error("Malformed official deployment branch identity");
  const [wire, source] = await Promise.all([
    get(feedUrl, fetcher),
    get(
      "https://raw.githubusercontent.com/tyRant-yun/AskSolver/" +
        branchHead +
        "/" +
        path,
      fetcher,
    ),
  ]);
  if (wire === null && source === null) {
    const history = await get(
      github + "/commits?sha=" + branchHead + "&path=" + path + "&per_page=1",
      fetcher,
      64 * 1024,
    );
    if (
      history === null ||
      !Array.isArray(JSON.parse(history)) ||
      JSON.parse(history).length !== 0
    )
      throw Error("Official feed may have existed: GENESIS reset forbidden");
    return { kind: "absent", branchHead };
  }
  if (wire === null || source === null || wire !== source)
    throw Error(
      "Live official feed and immutable gh-pages tip must match; wait for deployment",
    );
  if (policy.stage === "disabled")
    throw Error(
      "A deployed feed exists; disabled source cannot overwrite or remove it",
    );
  const verified = verifyNoticeWire(wire, policy.keys);
  if (policy.stage === "active")
    assertPublicationAnchor(verified, policy.genesisDigest);
  else if (verified.feed.generation !== 1 || !verified.feed.publication)
    throw Error("GENESIS review cannot reset established publication");
  return { kind: "present", branchHead, wire, verified };
}
function fresh(feed: NoticeFeed, now: number) {
  if (
    Date.parse(feed.validUntil) <= now ||
    Date.parse(feed.issuedAt) > now + 600_000
  )
    throw Error("New notice feed is expired or not yet valid");
}
export function reviewPublication(
  policy: NoticeProductionPolicy,
  deployed: Deployed,
  candidateWire: string | null,
  mode: "prepare" | "readback" | "ordinary",
  now = Date.now(),
) {
  if (policy.stage === "disabled") {
    if (candidateWire !== null || deployed.kind !== "absent")
      throw Error("Disabled notice source cannot publish/remove a feed");
    return { action: "disabled", branchHead: deployed.branchHead };
  }
  if (candidateWire === null) throw Error("Notice feed omission forbidden");
  const next = verifyNoticeWire(candidateWire, policy.keys);
  if (Date.parse(next.feed.issuedAt) > now + 600_000)
    throw Error("Notice feed is not yet valid");
  if (policy.stage === "active")
    assertPublicationAnchor(next, policy.genesisDigest);
  else if (next.feed.generation !== 1 || !next.feed.publication)
    throw Error("Reviewed GENESIS requires empty generation 1");
  if (deployed.kind === "present" && deployed.wire === candidateWire) {
    return {
      action: "preserve",
      branchHead: deployed.branchHead,
      generation: next.feed.generation,
      digest: next.digest,
      validUntil: next.feed.validUntil,
      expired: Date.parse(next.feed.validUntil) <= now,
    };
  }
  if (mode === "readback")
    throw Error("Readback must equal deployed official response bytes");
  if (mode === "ordinary")
    throw Error("Ordinary Pages deployment must preserve the exact deployed feed; use explicitly authorized notice publication");
  fresh(next.feed, now);
  if (deployed.kind === "absent") {
    if (policy.stage !== "genesis")
      throw Error("Active channel never permits GENESIS reset");
    return {
      action: "genesis",
      branchHead: deployed.branchHead,
      generation: 1,
      digest: next.digest,
      review: policy.review,
    };
  }
  if (policy.stage !== "active")
    throw Error("GENESIS cannot overwrite a deployed feed");
  const previous = deployed.verified;
  validateNoticeTransition(
    previous.feed,
    next.feed,
    true,
    new Set(previous.feed.publication!.lifetimeIds),
  );
  validatePublicationTransition(previous, next, true);
  for (const n of next.feed.notices) {
    const old = previous.feed.notices.find((x) => x.id === n.id);
    if (!old && (n.revision !== 1 || n.status !== "active"))
      throw Error("New notice requires active revision 1");
    if (old && (n.revision > old.revision + 1 || n.publishedAt !== old.publishedAt))
      throw Error("A notice revision must advance exactly once and preserve its original publication time");
    if (
      old &&
      Date.parse(old.expiresAt) <= Date.parse(next.feed.issuedAt) &&
      n.status === "active" &&
      Date.parse(n.expiresAt) > Date.parse(next.feed.issuedAt)
    )
      throw Error("Expired ID cannot reactivate; use a fresh ID");
  }
  return {
    action: "successor",
    branchHead: deployed.branchHead,
    generation: next.feed.generation,
    previousDigest: previous.digest,
    digest: next.digest,
    validUntil: next.feed.validUntil,
  };
}

export function signEnvelope(
  source: NoticeFeed,
  keyId: string,
  privatePem: string,
  keys?: NoticeOptions["keys"],
) {
  const key = createPrivateKey(privatePem),
    pub = createPublicKey(key);
  if (
    pub.asymmetricKeyType !== "rsa" ||
    (pub.asymmetricKeyDetails?.modulusLength ?? 0) < 3072
  )
    throw Error("Notice private signer must be RSA >=3072");
  if (
    keys &&
    (!Object.hasOwn(keys, keyId) || !createPublicKey(keys[keyId]).equals(pub))
  )
    throw Error("Notice signer does not match reviewed public pin");
  const bytes = Buffer.from(JSON.stringify(noticeFeed.parse(source)));
  const signature = sign(
    "RSA-SHA256",
    Buffer.concat([Buffer.from("asksolver.notice/1\n" + keyId + "\n"), bytes]),
    key,
  );
  const wire = JSON.stringify({
    keyId,
    payload: bytes.toString("base64"),
    signature: signature.toString("base64"),
  });
  const publicKeys = keys ?? {
    [keyId]: pub.export({ type: "spki", format: "pem" }).toString(),
  };
  verifyNoticeWire(wire, publicKeys);
  return { wire, publicKeys };
}
export function prepareProductionSource(
  policy: NoticeProductionPolicy,
  deployed: Deployed,
  source: NoticeFeed,
  now = Date.now(),
) {
  if (policy.stage === "disabled")
    throw Error("Production signing not provisioned");
  fresh(source, now);
  if (policy.stage === "genesis" && deployed.kind === "absent")
    return buildPublication(source);
  if (policy.stage !== "active" || deployed.kind !== "present")
    throw Error("Signed active predecessor required");
  return buildPublication(source, deployed.verified);
}
const stamp = (ms: number) =>
  new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
export type DraftAction =
  | { kind: "genesis" | "refresh" }
  | { kind: "withdraw"; id: string }
  | { kind: "upsert"; notice: Notice };
export function createNoticeDraft(
  policy: NoticeProductionPolicy,
  deployed: Deployed,
  action: DraftAction,
  now = Date.now(),
  validityDays = defaultNoticeValidityDays,
) {
  if (
    !Number.isInteger(validityDays) ||
    validityDays < 1 ||
    validityDays > maxNoticeValidityDays
  )
    throw Error("Invalid notice validity days");
  const issuedAt = stamp(now),
    validUntil = stamp(now + validityDays * 86_400_000);
  if (action.kind === "genesis") {
    if (policy.stage !== "genesis" || deployed.kind !== "absent")
      throw Error("GENESIS is first deployment only");
    return noticeFeed.parse({
      protocol: "asksolver.notice/1",
      generation: 1,
      issuedAt,
      validUntil,
      notices: [],
    });
  }
  if (policy.stage !== "active" || deployed.kind !== "present")
    throw Error("Expected actual deployed active predecessor");
  const previous = deployed.verified.feed;
  const notices = previous.notices.filter((n) => Date.parse(n.expiresAt) > now);
  if (action.kind === "withdraw") {
    const old = notices.find((n) => n.id === action.id);
    if (!old || old.status !== "active")
      throw Error("No active unexpired notice to withdraw");
    notices[notices.indexOf(old)] = {
      ...old,
      revision: old.revision + 1,
      status: "withdrawn",
    };
  } else if (action.kind === "upsert") {
    const next = notice.parse(action.notice),
      old = notices.find((n) => n.id === next.id);
    if (next.status !== "active" || Date.parse(next.expiresAt) <= now)
      throw Error("Upsert needs active unexpired bilingual notice");
    if (old) {
      if (old.status !== "active" || next.revision !== old.revision + 1 || next.publishedAt !== old.publishedAt)
        throw Error("Revision must increment exactly once and preserve publishedAt");
      notices[notices.indexOf(old)] = next;
    } else {
      if (
        next.revision !== 1 ||
        previous.publication!.lifetimeIds.includes(next.id)
      )
        throw Error("New revision 1 ID must never have appeared");
      notices.push(next);
    }
  }
  return noticeFeed.parse({
    protocol: "asksolver.notice/1",
    generation: previous.generation + 1,
    issuedAt,
    validUntil,
    notices,
  });
}
export { productionPolicy };
