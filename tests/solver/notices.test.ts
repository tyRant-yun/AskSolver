import { test } from "node:test";
import { strict as assert } from "node:assert";
import { generateKeyPairSync, sign } from "node:crypto";
import {
  mkdtempSync,
  mkdirSync,
  copyFileSync,
  rmSync,
  writeFileSync,
  readFileSync,
  existsSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  noticeCenter,
  projectLocalNotifications,
  assertNoticeKeySeparation,
  productionNoticeRuntimeKeys,
  verifyNoticeWire,
  type NoticeOptions,
  type NoticeTransport,
} from "../../runtime/notices.ts";
import type { NoticeFeed } from "../../contracts/notices.ts";
import {
  checkedPolicy, productionPolicy, assertPublicationAnchor,
} from "../../runtime/notice-publication.ts";

const pair = generateKeyPairSync("rsa", { modulusLength: 3072 });
const keys = {
  fixture: pair.publicKey.export({ type: "spki", format: "pem" }).toString(),
};
const begin = Date.parse("2026-12-25T00:00:00Z");
const text = {
  en: { title: "Fixture", summary: "Fixture only" },
  "zh-CN": { title: "测试公告", summary: "仅用于验收" },
};
const stamp = (ms: number) => new Date(ms).toISOString().replace(".000", "");
function fixture(
  generation: number,
  overrides: Partial<NoticeFeed["notices"][number]> = {},
): NoticeFeed {
  return {
    protocol: "asksolver.notice/1",
    generation,
    issuedAt: stamp(begin),
    validUntil: stamp(begin + 86_400_000),
    notices: [
      {
        id: "issue-one",
        revision: generation,
        category: "security",
        severity: "important",
        status: "active",
        platforms: ["win32"],
        channels: ["stable"],
        minVersion: "0.3.6",
        maxVersion: "0.3.6",
        publishedAt: stamp(begin),
        expiresAt: stamp(begin + 86_400_000),
        text,
        ...overrides,
      },
    ],
  };
}
function wire(feed: NoticeFeed | string, keyId = "fixture", signer = pair) {
  const bytes = Buffer.from(
    typeof feed === "string" ? feed : JSON.stringify(feed),
  );
  return JSON.stringify({
    keyId,
    payload: bytes.toString("base64"),
    signature: sign(
      "RSA-SHA256",
      Buffer.concat([
        Buffer.from("asksolver.notice/1\n" + keyId + "\n"),
        bytes,
      ]),
      signer.privateKey,
    ).toString("base64"),
  });
}
async function settled(service: ReturnType<typeof noticeCenter>) {
  for (let i = 0; i < 60; i++) {
    const value = service.command({ op: "get" }, []);
    if (value.status !== "busy") return value;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw Error("background feed did not settle");
}
test("offline authoring gate requires a verified preceding signed snapshot", () => {
  // Isolate fixture signing in a disabled source closure; never disable the
  // actual production config. Nested root resolves the same locked node_modules.
  const dir = mkdtempSync(join(process.cwd(), ".as-notice-author-"));
  try {
    for (const file of [
      "scripts/sign-notices.ts", "scripts/notice-operator.ts", "scripts/verify-notices.ts",
      "contracts/notices.ts", "contracts/notice-audience.ts", "runtime/notices.ts", "runtime/notice-publication.ts",
    ]) {
      const destination = join(dir, file);
      mkdirSync(dirname(destination), { recursive: true });
      copyFileSync(join(process.cwd(), file), destination);
    }
    writeFileSync(join(dir, "package.json"), JSON.stringify({ type: "module" }));
    writeFileSync(join(dir, "runtime/notice-production.json"),
      JSON.stringify({ stage: "disabled", keys: {} }));
    const now = Date.now();
    const original = fixture(1);
    original.issuedAt = stamp(now - 5000).replace(/\.\d{3}Z$/, "Z");
    original.validUntil = stamp(now + 3600000).replace(/\.\d{3}Z$/, "Z");
    original.notices[0].publishedAt = original.issuedAt;
    original.notices[0].expiresAt = original.validUntil;
    const src = join(dir, "source.json"),
      first = join(dir, "first.json"),
      next = join(dir, "next.json");
    const key = pair.privateKey
      .export({ type: "pkcs8", format: "pem" })
      .toString();
    const invoke = (out: string, base?: string) =>
      spawnSync(
        process.execPath,
        [
          "--import",
          "tsx",
          "scripts/sign-notices.ts",
          "--fixture",
          src,
          out,
          "fixture",
          ...(base ? [base] : []),
        ],
        { input: key, encoding: "utf8", cwd: dir },
      );
    writeFileSync(src, JSON.stringify(original));
    assert.notEqual(
      spawnSync(
        process.execPath,
        ["--import", "tsx", "scripts/sign-notices.ts", src, first, "fixture"],
        { input: key, encoding: "utf8", cwd: dir },
      ).status,
      0,
    );
    if (productionPolicy.stage !== "disabled") {
      const forbidden = join(dir, "forbidden-production.json");
      const rejected = spawnSync(process.execPath,
        ["--import", "tsx", "scripts/sign-notices.ts", "--fixture", src, forbidden, "fixture"],
        { input: key, encoding: "utf8" });
      assert.notEqual(rejected.status, 0);
      assert.match(rejected.stderr, /separate disabled fixture checkout/);
      assert.equal(existsSync(forbidden), false);
    }
    assert.equal(invoke(first).status, 0);
    assert.notEqual(
      spawnSync(
        process.execPath,
        ["--import", "tsx", "scripts/verify-notices.ts", first],
        { encoding: "utf8", cwd: dir },
      ).status,
      0,
    );
    assert.equal(
      verifyNoticeWire(readFileSync(first, "utf8"), keys).feed.generation,
      1,
    );
    const second: NoticeFeed = { ...original, generation: 2, notices: [] };
    writeFileSync(src, JSON.stringify(second));
    assert.notEqual(invoke(next).status, 0); // missing preceding feed
    assert.notEqual(invoke(next, first).status, 0); // must retain live item or explicit withdrawal
    assert.equal(existsSync(next), false);
    second.notices = [
      { ...original.notices[0], revision: 2, status: "withdrawn" },
    ] as typeof original.notices;
    writeFileSync(src, JSON.stringify(second));
    assert.equal(invoke(next, first).status, 0);
    assert.equal(
      verifyNoticeWire(readFileSync(next, "utf8"), keys).feed.notices[0].status,
      "withdrawn",
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
test("production trust is stage-gated, anchored and equivalent update SPKI cannot be reused", () => {
  assert.deepEqual(checkedPolicy({ stage: "disabled", keys: {} }).keys, {});
  if (productionPolicy.stage === "active") {
    const publicKeys = productionNoticeRuntimeKeys();
    assert.deepEqual(publicKeys, productionPolicy.keys);
    assert.notEqual(Object.keys(publicKeys).length, 0);
    const actual = verifyNoticeWire(readFileSync("site/notices/v1/feed.json", "utf8"), publicKeys);
    assertPublicationAnchor(actual, productionPolicy.genesisDigest);
    assert.throws(() => verifyNoticeWire(readFileSync("site/notices/v1/feed.json", "utf8"), keys));
  } else assert.deepEqual(productionNoticeRuntimeKeys(), {});
  assert.throws(() =>
    assertNoticeKeySeparation(keys, keys.fixture.replace(/\n/g, "\r\n")),
  );
  const separate = generateKeyPairSync("rsa", { modulusLength: 3072 })
    .publicKey.export({ type: "spki", format: "pem" })
    .toString();
  assert.doesNotThrow(() => assertNoticeKeySeparation(keys, separate));
});
test("strict signed bytes, key domain, duplicate keys, and semantic version applicability", () => {
  assert.equal(verifyNoticeWire(wire(fixture(1)), keys).feed.generation, 1);
  const raw = JSON.parse(wire(fixture(1)));
  raw.signature = raw.signature.replace(
    /^./,
    raw.signature[0] === "A" ? "B" : "A",
  );
  assert.throws(() => verifyNoticeWire(JSON.stringify(raw), keys));
  assert.throws(() => verifyNoticeWire(wire(fixture(1)), {}));
  const duplicate = JSON.stringify(fixture(1)).replace(
    '"generation":1',
    '"generation":0,"generation":1',
  );
  assert.throws(() => verifyNoticeWire(wire(duplicate), keys));
  assert.throws(() =>
    verifyNoticeWire(
      wire(fixture(1, { minVersion: "0.3.7", maxVersion: "0.3.6" })),
      keys,
    ),
  );
  assert.throws(() =>
    verifyNoticeWire(
      wire(
        fixture(1, {
          text: { ...text, en: { title: "bad", summary: "\u202e" } },
        }),
      ),
      keys,
    ),
  );
});
test("generation, read persistence, withdrawal, same-generation conflict, disabled and stale 304", async () => {
  let now = begin,
    current = wire(fixture(1)),
    calls = 0,
    notModified = false,
    lastTag: string | null = null;
  const transport: NoticeTransport = async (etag) => {
    calls++;
    lastTag = etag;
    return notModified
      ? { status: 304 }
      : { status: 200, wire: current, etag: '"fixture"' };
  };
  const dir = mkdtempSync(join(tmpdir(), "as-notice-test-"));
  const options: NoticeOptions = {
    version: "0.3.6",
    platform: "win32",
    channel: "stable",
    keys,
    transport,
    clock: () => now,
    jitter: () => 0,
  };
  let service = noticeCenter(dir, options);
  try {
    assert.equal((await settled(service)).remote.length, 1);
    assert.equal(
      service.command({ op: "markRead", id: "issue-one", revision: 1 }, [])
        .remote[0].read,
      true,
    );
    service.close();
    service = noticeCenter(dir, options);
    assert.equal((await settled(service)).remote[0].read, true);
    assert.equal(lastTag, '"fixture"');
    const refresh = async () => {
      now += 4000;
      service.command({ op: "refresh" }, []);
      return settled(service);
    };
    current = wire(
      fixture(1, {
        text: {
          ...text,
          en: { title: "Changed", summary: "Unsigned sequence conflict" },
        },
      }),
    );
    assert.equal((await refresh()).status, "rejected");
    assert.equal(
      service.command({ op: "get" }, []).remote[0].text.en.title,
      "Fixture",
    );
    const tombstone = fixture(2, { status: "withdrawn" });
    current = wire(tombstone);
    assert.equal((await refresh()).remote.length, 0);
    current = wire(fixture(1));
    assert.equal((await refresh()).remote.length, 0);
    current = wire(fixture(3)); // forbidden resurrection of a withdrawn ID
    assert.equal((await refresh()).remote.length, 0);
    assert.equal(service.command({ op: "get" }, []).status, "rejected");
    const preview = fixture(3, { id: "preview-only", channels: ["preview"] });
    preview.notices.push(...tombstone.notices);
    current = wire(preview);
    assert.equal((await refresh()).remote.length, 0);
    const next = fixture(4, { id: "new-notice" });
    next.notices.push(...preview.notices);
    current = wire(next);
    assert.equal((await refresh()).remote[0].read, false);
    service.command({ op: "setEnabled", enabled: false }, []);
    const before = calls;
    now += 8 * 3600_000;
    assert.equal(service.command({ op: "refresh" }, []).remote.length, 0);
    assert.equal(calls, before);
    service.close();
    service = noticeCenter(dir, options);
    assert.equal(service.command({ op: "get" }, []).enabled, false);
    assert.equal(calls, before);
    service.command({ op: "setEnabled", enabled: true }, []);
    assert.equal((await settled(service)).remote.length, 1);
    now = begin + 86_400_000 + 4000;
    notModified = true;
    service.command({ op: "refresh" }, []);
    const expired = await settled(service);
    assert.equal(expired.remote.length, 0);
    assert.equal(expired.history.length, 1);
    assert.equal(expired.status, "stale");
    now = begin - 30 * 60_000;
    assert.equal(service.command({ op: "get" }, []).remote.length, 0);
  } finally {
    service.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("unconfigured trust makes zero network calls and local receipt identities remain separate", () => {
  const dir = mkdtempSync(join(tmpdir(), "as-local-notice-"));
  let calls = 0;
  const service = noticeCenter(dir, {
    version: "0.3.6",
    channel: "stable",
    platform: "win32",
    keys: {},
    transport: async () => {
      calls++;
      throw Error();
    },
  });
  try {
    const jobs = [
      { source: "solver" as const, id: "same", status: "failed" as const },
      { source: "research" as const, id: "same", status: "failed" as const },
    ];
    assert.equal(
      service.command({ op: "refresh" }, jobs).status,
      "unconfigured",
    );
    assert.equal(calls, 0);
    const result = service.command(
      { op: "markLocalRead", source: "solver", id: "same", status: "failed" },
      jobs,
    );
    assert.equal(result.local[0].read, true);
    assert.equal(result.local[1].read, false);
    assert.equal(
      service.command({ op: "setEnabled", enabled: false }, jobs).status,
      "disabled",
    );
    const later = noticeCenter(dir, {
      version: "0.3.6",
      channel: "stable",
      platform: "win32",
      keys,
      transport: async () => {
        calls++;
        throw Error();
      },
    });
    try {
      assert.equal(later.command({ op: "refresh" }, jobs).enabled, false);
      assert.equal(calls, 0);
    } finally {
      later.close();
    }
    assert.throws(() =>
      service.command(
        { op: "markRead", id: "evil", revision: 1, command: "update" },
        jobs,
      ),
    );
  } finally {
    service.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("a rejected legacy remote cache cannot lock local receipts or opt-out", () => {
  const dir = mkdtempSync(join(tmpdir(), "as-notice-badcache-"));
  const jobs = [
    { source: "solver" as const, id: "local-one", status: "failed" as const },
  ];
  const file = join(dir, "notices.v1.json");
  writeFileSync(
    file,
    JSON.stringify({
      schema: "asksolver.notices.local/1",
      enabled: true,
      wire: "invalid signature",
      acceptedAt: begin,
      etag: null,
      read: {},
      localRead: [],
    }),
  );
  let calls = 0;
  const options: NoticeOptions = {
    version: "0.3.6",
    channel: "stable",
    platform: "win32",
    keys,
    clock: () => begin,
    transport: async () => {
      calls++;
      return { status: 200, wire: wire(fixture(1)) };
    },
  };
  let service = noticeCenter(dir, options);
  try {
    assert.equal(service.command({ op: "get" }, jobs).remote.length, 0);
    assert.equal(
      service.command({ op: "markLocalRead", ...jobs[0] }, jobs).local[0].read,
      true,
    );
    assert.equal(
      service.command({ op: "setEnabled", enabled: false }, jobs).enabled,
      false,
    );
    service.close();
    service = noticeCenter(dir, options);
    assert.equal(service.command({ op: "get" }, jobs).local[0].read, true);
    assert.equal(service.command({ op: "get" }, jobs).enabled, false);
    assert.equal(calls, 0);
  } finally {
    service.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("newest twenty research terminal receipts survive active jobs and do not include oldest entries", () => {
  const rows = Array.from({ length: 25 }, (_, i) => ({
    jobId: "job-" + (25 - i),
    status: "succeeded",
    result: { secret: "not exposed" },
  }));
  rows.splice(2, 0, {
    jobId: "running",
    status: "running",
    result: { secret: "not exposed" },
  });
  const local = projectLocalNotifications([], rows);
  assert.equal(local.length, 20);
  assert.deepEqual(
    local.map((j) => j.id),
    Array.from({ length: 20 }, (_, i) => "job-" + (25 - i)),
  );
  assert.equal(
    local.some((j) => j.id === "job-5" || j.id === "running" || "result" in j),
    false,
  );
});
test("corrupt cache and old-pin retirement recover only at the preserved high water", async () => {
  const dir = mkdtempSync(join(tmpdir(), "as-notice-rotate-"));
  const cacheFile = join(dir, "notices.cache.v2.json"),
    trustFile = join(dir, "notices.trust.v2.json");
  let now = begin,
    calls = 0,
    current = wire(fixture(2)),
    condition: string | null = null,
    notModified = false;
  const jobs = [
    { source: "research" as const, id: "local", status: "succeeded" as const },
  ];
  const transport: NoticeTransport = async (etag) => {
    condition = etag;
    calls++;
    return notModified
      ? { status: 304 }
      : { status: 200, wire: current, etag: '"live"' };
  };
  const options: NoticeOptions = {
    version: "0.3.6",
    channel: "stable",
    platform: "win32",
    keys,
    clock: () => now,
    transport,
  };
  let service = noticeCenter(dir, options);
  const refresh = async () => {
    now += 4000;
    service.command({ op: "refresh" }, []);
    return settled(service);
  };
  try {
    assert.equal((await settled(service)).remote[0].revision, 2);
    service.close();
    writeFileSync(cacheFile, "corrupt bytes");
    current = wire(fixture(1));
    service = noticeCenter(dir, options);
    assert.equal((await settled(service)).remote.length, 0);
    assert.equal(condition, null);
    const read = service.command({ op: "markLocalRead", ...jobs[0] }, jobs);
    assert.equal(read.local[0].read, true);
    assert.equal(read.status, "rejected");
    current = wire(fixture(3));
    assert.equal((await refresh()).remote[0].revision, 3);
    service.command({ op: "markRead", id: "issue-one", revision: 3 }, []);
    service.close();
    const rotated = generateKeyPairSync("rsa", { modulusLength: 3072 });
    const rotatedKeys = {
      new: rotated.publicKey.export({ type: "spki", format: "pem" }).toString(),
    };
    service = noticeCenter(dir, { ...options, keys: rotatedKeys });
    notModified = true;
    assert.equal((await settled(service)).remote.length, 0);
    assert.equal(condition, null);
    notModified = false;
    current = wire(fixture(2), "new", rotated);
    assert.equal((await refresh()).remote.length, 0);
    // Re-signing the identical accepted payload with the current pin is safe.
    current = wire(fixture(3), "new", rotated);
    assert.equal((await refresh()).remote[0].read, true);
    assert.equal(service.command({ op: "get" }, jobs).local[0].read, true);
    service.close();
    const trust = JSON.parse(readFileSync(trustFile, "utf8"));
    trust.digest = "0".repeat(64);
    writeFileSync(trustFile, JSON.stringify(trust));
    service = noticeCenter(dir, { ...options, keys: rotatedKeys });
    const before = calls;
    assert.equal(
      service.command({ op: "refresh" }, jobs).status,
      "trust-blocked",
    );
    assert.equal(service.command({ op: "get" }, jobs).remote.length, 0);
    assert.equal(calls, before);
    service.close();
    // Deleting both remote files must not silently create a fresh first-install floor.
    rmSync(trustFile);
    rmSync(cacheFile);
    service = noticeCenter(dir, { ...options, keys: rotatedKeys });
    assert.equal(
      service.command({ op: "refresh" }, jobs).status,
      "trust-blocked",
    );
    assert.equal(
      service.command({ op: "setEnabled", enabled: false }, jobs).enabled,
      false,
    );
    assert.equal(
      service.command({ op: "setEnabled", enabled: true }, jobs).status,
      "trust-blocked",
    );
    assert.equal(service.command({ op: "get" }, jobs).local[0].read, true);
    assert.equal(calls, before);
  } finally {
    service.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("observing corrupt ledger marks previous remote history even if old preferences did not", () => {
  const dir = mkdtempSync(join(tmpdir(), "as-notice-damaged-marker-"));
  let calls = 0;
  const options: NoticeOptions = {
    version: "0.3.6",
    channel: "stable",
    platform: "win32",
    keys,
    clock: () => begin,
    transport: async () => {
      calls++;
      return { status: 200, wire: wire(fixture(1)) };
    },
  };
  let service = noticeCenter(dir, { ...options, keys: {} });
  try {
    service.close();
    const trust = join(dir, "notices.trust.v2.json");
    writeFileSync(trust, "invalid");
    service = noticeCenter(dir, options);
    assert.equal(service.command({ op: "get" }, []).status, "trust-blocked");
    service.close();
    rmSync(trust);
    service = noticeCenter(dir, options);
    assert.equal(
      service.command({ op: "refresh" }, []).status,
      "trust-blocked",
    );
    assert.equal(calls, 0);
  } finally {
    service.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("corrupt local preferences opt out without erasing an intact remote high water", async () => {
  const dir = mkdtempSync(join(tmpdir(), "as-notice-bad-preferences-"));
  let calls = 0,
    current = wire(fixture(2));
  const jobs = [
    {
      source: "solver" as const,
      id: "after-damage",
      status: "failed" as const,
    },
  ];
  const options: NoticeOptions = {
    version: "0.3.6",
    channel: "stable",
    platform: "win32",
    keys,
    clock: () => begin,
    transport: async () => {
      calls++;
      return { status: 200, wire: current };
    },
  };
  let service = noticeCenter(dir, options);
  try {
    assert.equal((await settled(service)).remote[0].revision, 2);
    service.close();
    writeFileSync(
      join(dir, "notices.local.v2.json"),
      "corrupted local preferences",
    );
    service = noticeCenter(dir, options);
    const before = calls;
    assert.equal(service.command({ op: "get" }, jobs).enabled, false);
    assert.equal(calls, before);
    assert.equal(
      service.command({ op: "markLocalRead", ...jobs[0] }, jobs).local[0].read,
      true,
    );
    current = wire(fixture(1));
    service.command({ op: "setEnabled", enabled: true }, jobs);
    assert.equal((await settled(service)).remote[0].revision, 2);
    assert.equal(service.command({ op: "get" }, jobs).status, "rejected");
    assert.equal(service.command({ op: "get" }, jobs).local[0].read, true);
  } finally {
    service.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("retired notice ID cannot resurrect after omission even across restart", async () => {
  const dir = mkdtempSync(join(tmpdir(), "as-notice-retirement-"));
  let now = begin,
    current = wire(fixture(1));
  const options: NoticeOptions = {
    version: "0.3.6",
    channel: "stable",
    platform: "win32",
    keys,
    clock: () => now,
    transport: async () => ({ status: 200, wire: current }),
  };
  let service = noticeCenter(dir, options);
  const refresh = async () => {
    now += 4000;
    service.command({ op: "refresh" }, []);
    return settled(service);
  };
  try {
    assert.equal((await settled(service)).remote[0].revision, 1);
    service.command({ op: "markRead", id: "issue-one", revision: 1 }, []);
    current = wire(fixture(2, { status: "withdrawn" }));
    assert.equal((await refresh()).remote.length, 0);
    now = begin + 86400_000 + 4000;
    const omitted = {
      ...fixture(3),
      issuedAt: stamp(now),
      validUntil: stamp(now + 86400_000),
      notices: [],
    };
    current = wire(omitted);
    assert.equal((await refresh()).status, "fresh");
    service.close();
    service = noticeCenter(dir, options);
    assert.equal((await settled(service)).remote.length, 0);
    const reused: NoticeFeed = {
      ...omitted,
      generation: 4,
      issuedAt: stamp(now),
      notices: [
        {
          ...fixture(1).notices[0],
          publishedAt: stamp(now),
          expiresAt: stamp(now + 86400_000),
        },
      ],
    };
    current = wire(reused);
    const rejected = await refresh();
    assert.equal(rejected.status, "rejected");
    assert.equal(rejected.remote.length, 0);
    const newId = {
      ...reused,
      notices: [{ ...reused.notices[0], id: "genuinely-new" }],
    };
    current = wire(newId);
    assert.equal((await refresh()).remote[0].read, false);
  } finally {
    service.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("disabling aborts the background request without publishing a late reply", async () => {
  const dir = mkdtempSync(join(tmpdir(), "as-disabled-notice-"));
  let aborted = false;
  const service = noticeCenter(dir, {
    version: "0.3.6",
    channel: "stable",
    platform: "win32",
    keys,
    clock: () => begin,
    transport: async (_etag, signal) => {
      await new Promise<void>((resolve) =>
        signal.addEventListener(
          "abort",
          () => {
            aborted = true;
            resolve();
          },
          { once: true },
        ),
      );
      return { status: 200, wire: wire(fixture(1)) };
    },
  });
  try {
    assert.equal(service.command({ op: "get" }, []).status, "busy");
    assert.equal(
      service.command({ op: "setEnabled", enabled: false }, []).enabled,
      false,
    );
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(aborted, true);
    assert.equal(service.command({ op: "get" }, []).remote.length, 0);
  } finally {
    service.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("signed audience rules are local, bilingual, exact and bounded", async () => {
  const { noticeIdFor, noticeMatches, noticeTopic } = await import(
    "../../contracts/notice-audience.ts"
  );
  const id = noticeIdFor("driver-restart", {
    gpu: "nvidia",
    engine: "gpu",
    language: "zh",
    topic: "issue",
  });
  assert.equal(id, "aud1-nvidia-gpu-zh-issue-driver-restart");
  const v = verifyNoticeWire(wire(fixture(1, { id })), keys).feed.notices[0];
  const audience = {
    locale: "zh-CN" as const,
    adapters: ["intel", "nvidia"] as const,
    engines: new Set(["gpu" as const]),
  };
  assert.equal(noticeTopic(v.id), "issue");
  assert(noticeMatches(v.id, audience));
  assert(!noticeMatches(v.id, { ...audience, locale: "en" }));
  assert(!noticeMatches(v.id, { ...audience, adapters: [] }));
  assert(!noticeMatches(v.id, { ...audience, engines: new Set(["cpu"]) }));
  assert(
    noticeMatches("issue-one", {
      ...audience,
      engines: new Set(),
      adapters: [],
    }),
  );
  const recall = noticeIdFor("ninth", { topic: "recall" });
  assert.equal(noticeTopic(recall), "recall");
  assert(noticeMatches(recall, audience));
  assert.throws(() =>
    verifyNoticeWire(wire(fixture(1, { id: recall, severity: "info" })), keys),
  );
  assert.throws(() => noticeIdFor("a".repeat(60), { topic: "release" }));
  assert.throws(() =>
    verifyNoticeWire(
      wire(fixture(1, { id: "aud1-unknown-any-zh-issue-random" })),
      keys,
    ),
  );
  assert.throws(() =>
    verifyNoticeWire(
      wire(fixture(1, { id: "aud1-nvidia-gpu-zh-issue-moved" })).replace(
        '"keyId":"fixture"',
        '"keyId":"wrong"',
      ),
      keys,
    ),
  );
});

test("live desktop journals supply only confirmed terminal results and recovery is not a save", async () => {
  const { desktopComputeJobs } = await import(
    "../../runtime/desktop-compute-jobs.ts"
  );
  const dir = mkdtempSync(join(tmpdir(), "as-notify-job-"));
  const id = "da8f27e8-ca72-403c-8767-7850104b50f2";
  const prior = "cfaf9e1d-03f5-43d1-9310-8b9998871b1b";
  const hash = "b".repeat(64);
  const opts = {
    version: "0.4.0",
    platform: "win32" as const,
    channel: "stable" as const,
    keys: {},
  };
  const center = noticeCenter(dir, opts);
  try {
    const jobs = desktopComputeJobs(dir);
    jobs.start(
      {
        id,
        engine: "gpu",
        inputSha256: hash,
        storage: "policy",
        name: "do-not-emit",
        board: ["Ac", "9h", "7d"],
      },
      "train",
    );
    const list = () => projectLocalNotifications([], [], jobs.list());
    assert.deepEqual(list(), []);
    jobs.finish(id, {
      status: "recovery",
      reason: "CUDA_NATIVE_SOURCE_RETAINED",
    });
    const recovery = {
      source: "gpu" as const,
      id,
      status: "recovery" as const,
    };
    assert.deepEqual(list(), [recovery]);
    assert.equal(
      center.command({ op: "markLocalRead", ...recovery }, list()).local[0]
        .read,
      true,
    );
    jobs.finish(id, {
      status: "saved",
      output: { kind: "study", key: "a".repeat(64) },
      recoveredInputSha256: hash,
    });
    const saved = { source: "gpu" as const, id, status: "saved" as const };
    assert.deepEqual(list(), [saved]);
    assert.equal(
      center.command({ op: "markLocalRead", ...recovery }, list()).local[0]
        .read,
      false,
    );
    assert.equal(
      center.command({ op: "markLocalRead", ...saved }, list()).local[0].read,
      true,
    );
    jobs.start(
      { id: prior, engine: "cpu", inputSha256: hash, storage: "policy" },
      "saving",
    );
    const after = desktopComputeJobs(dir);
    const live = projectLocalNotifications([], [], after.list());
    const restarted = noticeCenter(dir, opts);
    try {
      const view = restarted.command({ op: "get" }, live);
      assert.deepEqual(
        view.local.find((x) => x.id === prior),
        { id: prior, source: "cpu", status: "interrupted", read: false },
      );
      assert.deepEqual(
        view.local.find((x) => x.id === id),
        { ...saved, read: true },
      );
      assert(!JSON.stringify(view).includes(hash));
      assert(!JSON.stringify(view).includes("do-not-emit"));
    } finally {
      restarted.close();
    }
  } finally {
    center.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("visible badge follows authorization, current display group, real engines and shared receipts", async () => {
  const { notificationView } = await import(
    "../../src/app/notification-view.ts"
  );
  const { desktopSnapshot } = await import(
    "../../contracts/desktop-platform.ts"
  );
  const { noticeResponse } = await import("../../contracts/notices.ts");
  const job = (kind: string, n: number) => ({
    kind,
    priority: "normal",
    id: n.toString(16).padStart(32, "0"),
    reserveBytes: 256,
    interruptible: false,
    status: "succeeded",
    queuedAt: 1,
    startedAt: 2,
    updatedAt: 3,
    read: false,
  });
  const state = desktopSnapshot.parse({
    protocol: "asksolver.desktop/1",
    connected: true,
    history: "ready",
    adapters: ["nvidia"],
    memory: {
      known: false,
      physical: 0,
      available: 0,
      commitLimit: 0,
      commitFree: 0,
      processFree: 0,
    },
    usage: {
      known: false,
      processes: 0,
      workingSet: 0,
      private: 0,
      peakCommit: 0,
      cpuMs: 0,
    },
    tasks: [
      job("gpu", 1),
      job("policy", 2),
      job("update", 3),
      job("verify", 4),
    ],
  });
  const note = {
    ...fixture(1, { id: "aud1-nvidia-policy-zh-recall-product" }).notices[0],
    read: false,
  };
  const raw = noticeResponse.parse({
    configured: true,
    enabled: true,
    status: "fresh",
    checkedAt: begin,
    remote: [note],
    history: [],
    local: [{ source: "gpu", id: "sample", status: "saved", read: false }],
  });
  const visible = notificationView(raw, "zh-CN", [], state);
  assert.equal(visible.important, true);
  assert.equal(visible.unread, 4);
  assert.deepEqual(
    visible.activity.map((j) => j.kind),
    ["update", "verify"],
  );
  state.tasks[2].read = true;
  assert.equal(notificationView(raw, "en", [], state).unread, 2);
  assert.equal(
    notificationView(raw, "zh-CN", [], { ...state, adapters: [] }).important,
    false,
  );
  assert.equal(
    notificationView(raw, "zh-CN", [], { ...state, connected: false }).unread,
    1,
  );
  assert.equal(notificationView(undefined, "zh-CN", [], state).unread, 0);
  assert.equal(
    notificationView(undefined, "zh-CN", [], state).activity.length,
    0,
  );
});
