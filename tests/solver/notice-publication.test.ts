import { test } from "node:test";
import { strict as assert } from "node:assert";
import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, unlinkSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { checkPagesCommit } from "../../scripts/notice-pages.ts";
import {
  noticeFeed,
  type Notice,
  type NoticeFeed,
} from "../../contracts/notices.ts";
import {
  feedUrl,
  noticeCenter,
  verifyNoticeWire,
} from "../../runtime/notices.ts";
import {
  checkedPolicy,
  spkiDigest,
  type NoticeProductionPolicy,
} from "../../runtime/notice-publication.ts";
import {
  observeDeployed,
  prepareProductionSource,
  reviewPublication,
  signEnvelope,
  createNoticeDraft,
  type Deployed,
} from "../../scripts/notice-operator.ts";

const pair = generateKeyPairSync("rsa", { modulusLength: 3072 }),
  update = generateKeyPairSync("rsa", { modulusLength: 3072 });
const pem = pair.publicKey.export({ type: "spki", format: "pem" }).toString(),
  key = pair.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const updater = spkiDigest(
  update.publicKey.export({ type: "spki", format: "pem" }).toString(),
);
const review = "reviewed genesis fixture",
  genesis = checkedPolicy({
    stage: "genesis",
    keys: { fixture: pem },
    review,
    updateSpkiSha256: updater,
  });
const head = "f".repeat(40),
  now = Date.parse("2026-12-25T10:00:00Z");
const time = (d: number) => new Date(now + d).toISOString().replace(".000", "");
const absent: Deployed = { kind: "absent", branchHead: head };
const raw = (
  generation: number,
  notices: Notice[] = [],
  at = 0,
): NoticeFeed => ({
  protocol: "asksolver.notice/1",
  generation,
  issuedAt: time(at),
  validUntil: time(at + 7 * 86400000),
  notices,
});
const item = (id = "issue"): Notice => ({
  id,
  revision: 1,
  category: "security",
  severity: "important",
  status: "active",
  platforms: ["win32"],
  channels: ["stable"],
  publishedAt: time(0),
  expiresAt: time(86400000),
  text: {
    en: { title: "Example", summary: "Use the release notes." },
    "zh-CN": { title: "测试", summary: "请阅读发布说明。" },
  },
});
function sign(
  policy: NoticeProductionPolicy,
  prev: Deployed,
  f: NoticeFeed,
  at = now,
) {
  const source = prepareProductionSource(policy, prev, f, at),
    { wire } = signEnvelope(source, "fixture", key, policy.keys);
  const verified = verifyNoticeWire(wire, policy.keys);
  return { kind: "present" as const, branchHead: head, wire, verified };
}
const first = sign(genesis, absent, raw(1)),
  active = checkedPolicy({
    stage: "active",
    keys: genesis.keys,
    review,
    updateSpkiSha256: updater,
    genesisDigest: first.verified.digest,
  });
const g2 = sign(active, first, raw(2, [item()]));
const withdrawal = sign(
  active,
  g2,
  raw(3, [{ ...item(), status: "withdrawn", revision: 2 }], 1000),
  now + 1000,
);
const retired = sign(active, withdrawal, raw(4, [], 86401000), now + 86401000);
function fake(
  live: string | null,
  branch: string | null,
  history: unknown = [],
  fail?: number,
): typeof fetch {
  return async (input, init) => {
    const url = String(input);
    assert.equal(init?.redirect, "error");
    assert.equal(init?.credentials, "omit");
    const response = (value: string | null) =>
      value === null
        ? new Response(null, { status: 404 })
        : new Response(value, { status: 200 });
    if (url.includes("/git/ref/heads/gh-pages"))
      return response(
        JSON.stringify({
          ref: "refs/heads/gh-pages",
          object: { type: "commit", sha: head },
        }),
      );
    if (url === feedUrl)
      return fail ? new Response(null, { status: fail }) : response(live);
    if (
      url ===
      "https://raw.githubusercontent.com/tyRant-yun/AskSolver/" +
        head +
        "/notices/v1/feed.json"
    )
      return response(branch);
    if (
      url.includes(
        "/commits?sha=" + head + "&path=notices/v1/feed.json&per_page=1",
      )
    )
      return response(JSON.stringify(history));
    throw Error("unexpected endpoint");
  };
}
test("exact official first-deployment evidence; 403, historical deletion, missing or divergent deployment fail closed", async () => {
  assert.deepEqual(await observeDeployed(genesis, fake(null, null)), absent);
  assert.equal(
    (await observeDeployed(active, fake(first.wire, first.wire))).kind,
    "present",
  );
  await assert.rejects(
    observeDeployed(genesis, fake(null, null, [{ sha: head }])),
  );
  await assert.rejects(observeDeployed(genesis, fake(null, null, [], 403)));
  await assert.rejects(observeDeployed(active, fake(first.wire, null)));
  await assert.rejects(observeDeployed(active, fake(first.wire, g2.wire)));
  await assert.rejects(
    observeDeployed(
      active,
      fake(g2.wire.replace(/.$/, "x"), g2.wire.replace(/.$/, "x")),
    ),
  );
});
test("reviewed genesis must be empty and one-time; distinct public SPKI and signature are required", () => {
  assert.throws(() =>
    checkedPolicy({
      stage: "genesis",
      keys: { fixture: pem },
      review,
      updateSpkiSha256: spkiDigest(pem),
    }),
  );
  assert.throws(() =>
    checkedPolicy({
      stage: "genesis",
      keys: { fixture: key },
      review,
      updateSpkiSha256: updater,
    }),
  );
  assert.throws(() =>
    prepareProductionSource(genesis, absent, raw(1, [item()]), now),
  );
  assert.throws(() => prepareProductionSource(genesis, first, raw(1), now));
  assert.throws(() =>
    reviewPublication(active, absent, first.wire, "prepare", now),
  );
  assert.equal(
    reviewPublication(genesis, absent, first.wire, "prepare", now).action,
    "genesis",
  );
  assert.throws(() =>
    reviewPublication(genesis, first, g2.wire, "prepare", now),
  );
  assert.throws(() => signEnvelope(raw(1), "unknown", key, active.keys));
});
test("actual predecessor CAS, exact generation, revision, tombstones, lifetime IDs, ordinary deploy and readback", () => {
  assert.equal(
    reviewPublication(active, first, g2.wire, "prepare", now).action,
    "successor",
  );
  assert.equal(
    reviewPublication(active, g2, g2.wire, "readback", now).action,
    "preserve",
  );
  assert.equal(
    reviewPublication(active, g2, g2.wire, "prepare", now + 8 * 86400000)
      .action,
    "preserve",
  );
  assert.throws(() => reviewPublication(active, g2, null, "prepare", now));
  assert.throws(() =>
    reviewPublication(active, g2, first.wire, "prepare", now),
  );
  assert.throws(() =>
    reviewPublication(active, first, withdrawal.wire, "prepare", now + 1000),
  );
  const changed = sign(
    active,
    g2,
    raw(
      3,
      [
        {
          ...item(),
          text: {
            ...item().text,
            en: { title: "changed", summary: "changed" },
          },
        },
      ],
      1000,
    ),
    now + 1000,
  );
  assert.throws(() =>
    reviewPublication(active, g2, changed.wire, "prepare", now + 1000),
  );
  const removed = sign(active, g2, raw(3, [], 1000), now + 1000);
  assert.throws(() =>
    reviewPublication(active, g2, removed.wire, "prepare", now + 1000),
  );
  assert.throws(() =>
    reviewPublication(active, withdrawal, g2.wire, "readback", now + 1000),
  );
  assert.equal(
    reviewPublication(active, g2, withdrawal.wire, "prepare", now + 1000)
      .action,
    "successor",
  );
  assert.equal(
    reviewPublication(
      active,
      withdrawal,
      retired.wire,
      "prepare",
      now + 86401000,
    ).action,
    "successor",
  );
  assert.deepEqual(retired.verified.feed.publication?.lifetimeIds, ["issue"]);
  const replay = sign(
    active,
    retired,
    raw(5, [{ ...item(), expiresAt: time(3 * 86400000) }], 86402000),
    now + 86402000,
  );
  assert.throws(() =>
    reviewPublication(active, retired, replay.wire, "prepare", now + 86402000),
  );
  const tampered = {
    ...retired.verified.feed,
    publication: { ...retired.verified.feed.publication!, lifetimeIds: [] },
  };
  const bad = signEnvelope(tampered, "fixture", key, active.keys).wire;
  assert.throws(() =>
    reviewPublication(active, withdrawal, bad, "prepare", now + 86401000),
  );
  assert.throws(() =>
    reviewPublication(
      checkedPolicy({ stage: "disabled", keys: {} }),
      g2,
      null,
      "prepare",
      now,
    ),
  );
});
test("draft upsert/withdraw/refresh refuses reused ID, missing translations, links and source-authored history", () => {
  assert.equal(
    createNoticeDraft(genesis, absent, { kind: "genesis" }, now).notices.length,
    0,
  );
  assert.deepEqual(
    createNoticeDraft(
      active,
      g2,
      { kind: "withdraw", id: "issue" },
      now + 1000,
    ).notices.map((n) => [n.status, n.revision]),
    [["withdrawn", 2]],
  );
  assert.equal(
    createNoticeDraft(active, g2, { kind: "refresh" }, now + 1000).generation,
    3,
  );
  assert.throws(() =>
    createNoticeDraft(
      active,
      retired,
      { kind: "upsert", notice: { ...item(), expiresAt: time(4 * 86400000) } },
      now + 86401000,
    ),
  );
  assert.throws(() =>
    noticeFeed.parse(
      raw(2, [
        {
          ...item(),
          text: {
            ...item().text,
            en: { title: "hello", summary: "https://example.com" },
          },
        },
      ]),
    ),
  );
  assert.throws(() =>
    prepareProductionSource(active, first, g2.verified.feed, now),
  );
});
test("production client verifies genesis and remembers signed missed lifetime IDs, rejects reuse", async () => {
  const dir = mkdtempSync(join(tmpdir(), "notice-production-client-"));
  let at = now + 86401000,
    current = retired.wire;
  const svc = noticeCenter(dir, {
    version: "0.3.8",
    channel: "stable",
    platform: "win32",
    keys: active.keys,
    genesisDigest: first.verified.digest,
    clock: () => at,
    transport: async () => ({ status: 200, wire: current }),
  });
  const settle = async () => {
    for (let i = 0; i < 80; i++) {
      const r = svc.command({ op: "get" }, []);
      if (r.status !== "busy") return r;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw Error("not settled");
  };
  try {
    svc.command({ op: "refresh" }, []);
    assert.equal((await settle()).status, "fresh");
    const replay = sign(
      active,
      retired,
      raw(5, [{ ...item(), expiresAt: time(3 * 86400000) }], 86405000),
      now + 86405000,
    );
    at = now + 86405000;
    current = replay.wire;
    svc.command({ op: "refresh" }, []);
    assert.equal((await settle()).status, "rejected");
  } finally {
    svc.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("ordinary Pages exact committed snapshot cannot be omitted, advanced or overwritten; explicit publication is CAS-only", t=>{
  const root=mkdtempSync(join(tmpdir(),"notice-pages-"));t.after(()=>rmSync(root,{recursive:true,force:true}));
  const git=(...args:string[])=>execFileSync("git",args,{cwd:root,encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trim();
  git("init","-q");git("config","user.name","Notice fixture");git("config","user.email","qa@example.invalid");
  const file=join(root,"notices/v1/feed.json");mkdirSync(join(root,"notices/v1"),{recursive:true});
  const commit=(msg:string)=>{git("add","-A");git("commit","-qm",msg);return git("rev-parse","HEAD");};
  writeFileSync(join(root,"index.html"),"base");const base=commit("before genesis");
  const absentAt={...absent,branchHead:base};writeFileSync(file,first.wire);const firstCommit=commit("genesis fixture");
  assert.throws(()=>checkPagesCommit(root,firstCommit,genesis,absentAt,false,now),/Ordinary Pages/);
  assert.equal(checkPagesCommit(root,firstCommit,genesis,absentAt,true,now).action,"genesis");
  const current={...first,branchHead:firstCommit};
  writeFileSync(join(root,"index.html"),"normal site change");const website=commit("keep exact feed");
  assert.equal(checkPagesCommit(root,website,active,current,false,now).action,"preserve");
  assert.equal(checkPagesCommit(root,website,active,current,false,now+8*86400000).action,"preserve");
  git("checkout","--detach",firstCommit);writeFileSync(file,g2.wire);const successor=commit("notice change");
  assert.throws(()=>checkPagesCommit(root,successor,active,current,false,now),/Ordinary Pages/);
  assert.equal(checkPagesCommit(root,successor,active,current,true,now).action,"successor");
  assert.throws(()=>checkPagesCommit(root,successor,active,{...current,branchHead:website},true,now),/sole parent/);
  git("checkout","--detach",firstCommit);unlinkSync(file);writeFileSync(join(root,"index.html"),"lost feed");const dropped=commit("ordinary omission");
  assert.throws(()=>checkPagesCommit(root,dropped,active,current,false,now),/omission/);
  if(process.platform!=="win32"){
    git("checkout","--detach",firstCommit);unlinkSync(file);symlinkSync("../../index.html",file);const link=commit("symlink feed");
    assert.throws(()=>checkPagesCommit(root,link,active,current,true,now),/regular tracked file/);
  }
});
test("production manual signing cannot jump revisions or rewrite original publication time",()=>{
  const jumped=sign(active,g2,raw(3,[{...item(),revision:3}],1000),now+1000);
  assert.throws(()=>reviewPublication(active,g2,jumped.wire,"prepare",now+1000),/advance exactly once/);
  const retimed=sign(active,g2,raw(3,[{...item(),revision:2,publishedAt:time(1000)}],1000),now+1000);
  assert.throws(()=>reviewPublication(active,g2,retimed.wire,"prepare",now+1000),/preserve/);
});

test("long validity is bounded; legacy refresh and notice expiry stay independent", async () => {
  const day = 86_400_000;
  const draft = createNoticeDraft(active, g2, { kind: "refresh" }, now + 1000);
  assert.equal(Date.parse(draft.validUntil) - Date.parse(draft.issuedAt), 180 * day);
  assert.equal(draft.generation, 3);
  const short = createNoticeDraft(active, g2, { kind: "refresh" }, now + 1000, 7);
  assert.equal(Date.parse(short.validUntil) - Date.parse(short.issuedAt), 7 * day);
  const max = createNoticeDraft(active, g2, { kind: "refresh" }, now + 1000, 365);
  const signed = sign(active, g2, max, now + 1000);
  assert.equal(verifyNoticeWire(signed.wire, active.keys).feed.validUntil, max.validUntil);
  assert.equal(reviewPublication(active, g2, signed.wire, "prepare", now + 1000).action, "successor");
  assert.throws(() => signEnvelope({ ...max, validUntil: time(1000 + 365 * day + 1000) }, "fixture", key, active.keys), /invalid feed lifetime/);
  for (const invalid of [0, -1, 366, 1.5, NaN, Infinity]) {
    assert.throws(() => createNoticeDraft(active, g2, { kind: "refresh" }, now, invalid), /Invalid notice validity days/);
  }
  const long = sign(active, g2, draft, now + 1000);
  assert.throws(() => reviewPublication(active, long, g2.wire, "prepare", now + 1000));
  const dir = mkdtempSync(join(tmpdir(), "notice-long-validity-"));
  let at = now + 1000;
  const svc = noticeCenter(dir, {
    version: "0.6.0",
    channel: "stable",
    platform: "win32",
    keys: active.keys,
    genesisDigest: first.verified.digest,
    clock: () => at,
    transport: async () => ({ status: 200, wire: long.wire }),
  });
  const settle = async () => {
    for (let i = 0; i < 80; i++) {
      const r = svc.command({ op: "get" }, []);
      if (r.status !== "busy") return r;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw Error("not settled");
  };
  try {
    svc.command({ op: "refresh" }, []);
    assert.equal((await settle()).remote.length, 1);
    at = now + day;
    const expired = await settle();
    assert.equal(expired.remote.length, 0);
    assert.equal(expired.history.length, 1);
    assert.equal(expired.status, "fresh");
  } finally {
    svc.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
