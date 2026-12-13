import { physicalFlopKey } from "../../contracts/solver/offline-turn-source";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { zstdCompressSync } from "node:zlib";
import { createDroppedOfflineTurnApi, createOfflineTurnApi } from "../../runtime/analysis/offline-turn-source.cjs";

const hash = (b: Buffer | string) =>
  createHash("sha256").update(b).digest("hex");
const json = (x: unknown) => Buffer.from(JSON.stringify(x));
const click = (
  action: string,
  ch: number,
  sizeCbb = -1,
  card = -1,
  boundary = false,
) => ({ action, ch, sizeCbb, card, boundary, allIn: false });

test("ordinary optional offline library reads only addressed blocks, preserves river boundary and fails closed on corruption", async () => {
  const sandbox = mkdtempSync(join(tmpdir(), "riverline-turn-only-"));
  try {
    const root = join(sandbox, "library"),
      profile = join(sandbox, "profile"),
      key = "2c7d8h";
    const board = join(root, "boards", key);
    mkdirSync(board, { recursive: true });
    mkdirSync(profile);
    assert.equal(createOfflineTurnApi(profile), undefined);
    const first = Buffer.alloc(131072),
      second = Buffer.from([0xff, 0x0f, 0]),
      compressed: Buffer[] = [];
    second.copy(first);
    const policyRows = (at: number) => ({
      at,
      len: 3,
      rows: 2,
      arity: 2,
      sha256: hash(second),
    });
    const graph = {
      0: { kind: "d", d: 3, base: 0, edges: [click("Check", 1)] },
      1: {
        kind: "d",
        d: 3,
        base: 1,
        edges: [click("Check", 2), click("Bet", 6, 660)],
        policy: policyRows(0),
      },
      2: { kind: "c", d: 3, base: 45, edges: [click("Deal", 3, -1, 31)] },
      3: {
        kind: "d",
        d: 4,
        base: 1,
        edges: [click("Check", 4), click("Bet", 6, 660)],
        policy: policyRows(131072),
      },
      4: { kind: "c", d: 4, base: 44, edges: [click("Deal", 5, -1, 45, true)] },
      6: { kind: "f", d: 4, base: 0, edges: [], terminal: 1000 },
    };
    let start = 0,
      offset = 0;
    const blocks = [first, second].map((raw) => {
      const packed = zstdCompressSync(raw);
      const x = {
        start,
        offset,
        decoded: raw.length,
        bytes: packed.length,
        sha256: hash(packed),
        decodedSha256: hash(raw),
      };
      start += raw.length;
      offset += packed.length;
      compressed.push(packed);
      return x;
    });
    const frame = Buffer.from(
      "synthetic-turn-study/1\n2c,7d,8h\n2000\n9000\n100\nAcKd:1,AsQd:0.4\nAhJh:1,9dTs:0.6\n",
    );
    const nav = json(graph),
      navZ = zstdCompressSync(nav),
      data = Buffer.concat(compressed);
    writeFileSync(join(board, "input.frame"), frame);
    writeFileSync(join(board, "turn-topology.json.zst"), navZ);
    const bank = join(board, "turn-policy.q12.blocks");
    writeFileSync(bank, data);
    const archive = {
      input: { path: "input.frame", bytes: frame.length, sha256: hash(frame) },
      nav: {
        path: "turn-topology.json.zst",
        bytes: navZ.length,
        sha256: hash(navZ),
        decoded: nav.length,
        decodedSha256: hash(nav),
      },
      policy: {
        path: "turn-policy.q12.blocks",
        format: "riverline-turn-policy-blocks/1",
        bytes: data.length,
        decoded: start,
        blocks,
      },
    };
    const manifest = json({
      schema: "riverline-offline-turn-study/2",
      visibility: "private",
      canonical: { key },
      board: ["2c", "7d", "8h"],
      archive,
      source: {
        orderedSeatRangeSha256: [
          hash("AcKd:1,AsQd:0.4"),
          hash("AhJh:1,9dTs:0.6"),
        ],
        halfNashConvCbb: 1,
        frameSha256: hash(frame),
      },
    });
    writeFileSync(join(board, "manifest.json"), manifest);
    const catalog = json({
      schema: "riverline-offline-turn-catalog/2",
      entries: [{ key, label: "合成场景", manifestSha256: hash(manifest) }],
    });
    const mount = join(profile, "offline-turn-library.json");
    writeFileSync(join(root, "catalog.json"), catalog);
    writeFileSync(
      mount,
      json({
        schema: "riverline-offline-turn-mount/1",
        root,
        catalogSha256: hash(catalog),
      }),
    );
    type View = {
      kind: string;
      code?: string;
      readStats: { verifiedPolicyBlocks: number };
      rows?: { allocation: number[] }[];
    };
    const api = createOfflineTurnApi(profile)!;
    const a = api.view(key, null) as View;
    assert.equal(a.kind, "decision");
    assert.equal(a.readStats.verifiedPolicyBlocks, 1);
    assert.deepEqual(
      a.rows?.map((r) => r.allocation),
      [
        [1, 0],
        [0, 1],
      ],
    );
    const other = api.view(key, null, 0) as View;
    assert.equal(other.rows?.[0]?.allocation, null);
    const proof = api.view(key, "0.0.0");
    assert.equal(proof.steps[0].forced, true);
    assert.equal(proof.steps[0].conditionalProbability, 1);
    assert(Math.abs(proof.steps[1].conditionalProbability! - 0.625) < 1e-12);
    assert(Math.abs(proof.steps[2].conditionalProbability! - 1 / 45) < 1e-12);
    assert(Math.abs(proof.actionHistory.actionProduct! - 0.625) < 1e-12);
    assert(Math.abs(proof.actionHistory.fullProduct! - 0.625 / 45) < 1e-12);
    assert(
      Math.abs(
        proof.actionHistory.priorAction!.comboContributions.reduce(
          (total, r) => total + r.reach * r.frequency,
          0,
        ) - 0.625,
      ) < 1e-12,
    );
    const b = api.view(key, "0.0.0") as View;
    assert.equal(b.readStats.verifiedPolicyBlocks, 2);
    const river = api.view(key, "0.0.0.0.0");
    assert.equal(river.kind, "river");
    assert.equal(river.code, "RIVER_RESOLVE_REQUIRED");
    assert.equal(river.rows, undefined);
    assert.throws(()=>api.riverRequest(key,"0.0.0.0.0","0".repeat(64),"qa"),{code:"RIVER_STALE_SOURCE"});
    assert.throws(()=>api.riverRequest(key,"0",api.view(key,"0").identity,"qa"),{code:"RIVER_BOUNDARY_REQUIRED"});
    assert.throws(()=>api.riverRequest(key,"0.0.0.0.0",river.identity,"qa"),{code:"RIVER_UNSUPPORTED_GAME"});
    assert.throws(() => api.view(key, "0.9"), { code: "INVALID_PATH" });
    const eq = await api.equity(key, null, 0);
    assert.equal(eq.method, "exact-showdown-reached-range/1");
    assert.equal(eq.cacheHit, false);
    assert.equal(eq.player, 0);
    assert.equal(eq.runouts, 1176);
    assert(eq.results.every(r => r.equity !== null && r.equity >= 0 && r.equity <= 1));
    const cached = await api.equity(key, "0", 0);
    assert.equal(cached.cacheHit, true);
    assert.deepEqual(cached.results, eq.results);
    const reverse = await api.equity(key, "0", 1);
    assert.equal(reverse.cacheHit, false);
    assert.equal(reverse.player, 1);
    const cancellation = new AbortController();
    cancellation.abort();
    await assert.rejects(api.equity(key, "0.0.0", 1, cancellation.signal), { code:"EQUITY_CANCELLED" });
    await assert.rejects(api.equity(key, "0.0.0.0.0", 0), { code:"EQUITY_UNSUPPORTED_POSITION" });
    const dropRoot=join(sandbox,"solutions"), dropApi=createDroppedOfflineTurnApi(dropRoot)!;
    assert.deepEqual(dropApi.catalog().entries,[]);
    mkdirSync(dropRoot);
    for (const name of ["complete-a","complete-b"]) {
      const copy=join(dropRoot,name);
      mkdirSync(copy);
      for (const file of ["input.frame","turn-topology.json.zst","turn-policy.q12.blocks","manifest.json"])
        copyFileSync(join(board,file),join(copy,file));
    }
    const invalid=join(dropRoot,"untrusted"), partial=join(dropRoot,"partial");
    mkdirSync(invalid);
    mkdirSync(partial);
    const invalidManifest=JSON.parse(manifest.toString("utf8"));
    invalidManifest.archive.nav.path="../turn-topology.json.zst";
    writeFileSync(join(invalid,"manifest.json"),json(invalidManifest));
    writeFileSync(join(partial,"manifest.json"),manifest);
    const discovered=dropApi.catalog();
    assert.equal(discovered.entries.length,1);
    assert.equal(discovered.skipped,2);
    const one=discovered.entries[0];
    assert.equal(one.profile,"solutions");
    assert.equal(one.key,key+"-"+hash(manifest));
    assert.equal(dropApi.view(one.key,null).identity,hash(manifest));
    assert.throws(()=>dropApi.view("../"+one.key,null),{ code:"UNKNOWN_BOARD" });
    assert.deepEqual(api.catalog().entries.map(e=>e.key),[key]);
    const bad = readFileSync(bank);
    bad[blocks[1].offset + 2] ^= 1;
    writeFileSync(bank, bad);
    const restored = createOfflineTurnApi(profile)!;
    assert.equal((restored.view(key, null) as View).kind, "decision");
    assert.throws(() => restored.view(key, "0.0.0"));
    writeFileSync(
      mount,
      json({
        schema: "riverline-offline-turn-mount/1",
        root,
        catalogSha256: "0".repeat(64),
      }),
    );
    assert.throws(() => createOfflineTurnApi(profile));
  } finally {
    rmSync(sandbox, { recursive: true, force: true });
  }
});

test("physical flop entry accepts mixed notation and ordering but never swaps suits", () => {
  assert.equal(physicalFlopKey("8♦,2♣ 7♣"), physicalFlopKey("2c7C8d"));
  assert.equal(physicalFlopKey("8♦,2♣ 7♣"), "2c7c8d");
  assert.notEqual(physicalFlopKey("2c 7c 8d"), physicalFlopKey("2h 7h 8s"));
  assert.equal(physicalFlopKey("10s, 2♣, Qh"), "2cQhTs");
  assert.equal(physicalFlopKey("2c2c8d"), null);
  assert.equal(physicalFlopKey("3♠Qd"), null);
  assert.equal(physicalFlopKey("2c7c8dxx"), null);
});
