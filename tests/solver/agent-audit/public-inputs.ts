// Deliberately a reader for six immutable public files only. No production
// study reader, product EV, combo metric or tool response is used as oracle.
import { createHash } from "node:crypto";
import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { join } from "node:path";
import { inflateSync, zstdDecompressSync } from "node:zlib";
import assert from "node:assert/strict";
import { fixtures } from "../coach-evaluation.ts";
import { near, sum, type Game, type Seat, type Mix } from "./river-math.ts";

export const pins = {
  ...fixtures,
  Q: {
    id: "2e4d2dfc8afbf847b3daa3c082f3c2c788fba17873f7bebacbf88fc316bf53fc",
    sha256: "809c39766042816d4d040ba27f1af7d830b58a21bbb2725c3936006bf7ed4001",
  },
  M: {
    id: "305b06ba332894fddb9078213779264003ca77832bfde390a90b2d53f6558e1a",
    sha256: "aac97b90c55e291bee09bb220798acadd2773ab026592ae77397feac7a5827d8",
  },
  G: {
    id: "b86d6ee1ea1c5226bbf051a2e556a73614a914b2428d487c80f281b901975069",
    sha256: "f4887c5185b38ac33b73ca8d89a2ca2d196eefb3e715ec34dc87f64942978cee",
  },
} as const;
export type Tag = keyof typeof pins;
type Header = {
  game: Game;
  gameId: string;
  contextId: string;
  provenance: {
    referenceStudyId?: string;
    referenceRoot?: (number | string)[];
    referencePath?: (number | string)[];
    rounds?: number;
    fixture?: string;
    halfCbb?: number;
    targetCbb?: number;
    targetMet?: boolean;
  };
};
type Block = [number, number, number, string];
type S3 = { meta: Header; blocks: Block[]; layout: string };
type Reader = (offset: number, length: number, checksum?: string) => Buffer;
const hash = (data: Buffer) => createHash("sha256").update(data).digest("hex");

function readPinned<T>(
  root: string,
  tag: Tag,
  decode: (raw: Buffer, read: Reader) => T,
) {
  const fd = openSync(join(root, tag, "study.rls"), "r");
  try {
    const size = fstatSync(fd).size;
    assert.ok(size > 48 && size < 500_000_000);
    const read: Reader = (offset, length, checksum) => {
      assert.ok(
        offset >= 0 &&
          length > 0 &&
          length <= 8 * 1024 * 1024 &&
          offset + length <= size,
      );
      const buf = Buffer.alloc(length);
      assert.equal(readSync(fd, buf, 0, length, offset), length);
      if (checksum) assert.equal(hash(buf), checksum);
      return buf;
    };
    const h = createHash("sha256"),
      chunk = 1 << 20;
    for (let i = 0; i < size; i += chunk)
      h.update(read(i, Math.min(chunk, size - i)));
    assert.equal(h.digest("hex"), pins[tag].sha256, tag + " file identity");
    const tail = read(size - 48, 48);
    const s1 = tag === "B" || tag === "C";
    assert.equal(tail.toString("ascii", 40), s1 ? "RLSTUDY1" : "RLSTUDY3");
    if (!s1) assert.equal(tail.subarray(0, 32).toString("hex"), pins[tag].id);
    const length = Number(tail.readBigUInt64LE(32));
    const manifest = read(size - (s1 ? 16 : 48) - length, length, pins[tag].id);
    return decode(manifest, read);
  } finally {
    closeSync(fd);
  }
}

type StoredRow = {
  combo: string;
  strategy: number[] | null;
  actionEv: number[] | null;
  reach: number;
  opponentMass: number;
  jointMass: number;
  ev: number | null;
  eq: number | null;
};
type StoredNode = {
  path: number[];
  actor: Seat | null;
  actions: string[];
  frequencies: number[];
  absoluteReach: number;
  potBb: number;
  ev: number[];
  eq: number[];
};
type Target = {
  reference: number;
  target: number;
  onReference: number;
  achieved: number;
};
type LockQuality = {
  targets: Target[];
  restricted: { halfNashConvPctPot: number };
  unlocked: { halfNashConvPctPot: number };
};
export function lessonWindow(root: string, tag: "B" | "C") {
  return readPinned(root, tag, (raw, read) => {
    const {
      meta,
      nodes,
      hands,
    }: {
      meta: Header & { quality: { solution: LockQuality } };
      nodes: [StoredNode, [number, number, string][]][];
      hands: Game["hands"];
    } = JSON.parse(raw.toString());
    assert.deepEqual(hands, meta.game.hands);
    const pages = new Map<
      string,
      { node: StoredNode; rows: StoredRow[]; policy: Mix }
    >();
    let pos = 0;
    for (const [node, blocks] of nodes) {
      const rows: StoredRow[] = blocks.flatMap(([length, bytes, sha]) => {
        const data = inflateSync(read(pos, length, sha), {
          maxOutputLength: bytes,
        });
        pos += length;
        assert.equal(data.length, bytes);
        return JSON.parse(data.toString());
      });
      assert.deepEqual(
        rows.map((row) => row.combo),
        hands.flat(),
      );
      if (node.actor === null) continue;
      const start = node.actor ? hands[0].length : 0;
      const actor = rows.slice(start, start + hands[node.actor].length);
      pages.set(node.path.join(), {
        node,
        rows: actor,
        policy: actor.map((row) => row.strategy),
      });
    }
    return {
      meta,
      at(path: number[]) {
        const entry = pages.get(path.join());
        assert.ok(entry);
        return entry;
      },
    };
  });
}

function zstd(buffer: Buffer, bytes: number) {
  const raw = zstdDecompressSync(buffer, { maxOutputLength: bytes });
  assert.equal(raw.length, bytes);
  return raw;
}
function unshuffle(buffer: Buffer) {
  const data = Buffer.alloc(buffer.length),
    width = buffer.length / 4;
  for (let j = 0; j < 4; j++)
    for (let i = 0; i < width; i++) data[4 * i + j] = buffer[j * width + i];
  return data;
}
function policy(
  plane: Buffer,
  slot: number,
  width: number,
  arity: number,
  skip = 0,
): Mix {
  return Array.from({ length: width }, (_, i) => {
    if (i < skip) return null;
    const words = Array.from({ length: arity }, (_, a) =>
      plane.readFloatLE(4 * (slot + a * (width - skip) + i - skip)),
    );
    const total = sum(words);
    assert.ok(words.every((x) => Number.isFinite(x) && x >= 0));
    return words.map((x) => (total ? x / total : 1 / arity));
  });
}

// Frozen template offsets, in float words. Read only the three reached
// banks. A front frame consists of policy, values and action-EVs, each
// shuffled separately. The full river frame contains only policy.
export function lesson(root: string) {
  return readPinned(root, "A", (raw, read) => {
    const { layout, meta, blocks }: S3 = JSON.parse(raw.toString());
    assert.equal(layout, "physical");
    function bank(g: number, r: number, words: number, values = 0) {
      let pos = 8;
      for (const [group, river, length, sha] of blocks) {
        if (group === g && river === r) {
          const data = zstd(
            read(pos, length, sha),
            4 * (values ? words * 2 + values : words),
          );
          return {
            mix: unshuffle(data.subarray(0, words * 4)),
            values: unshuffle(data.subarray(words * 4, (words + values) * 4)),
            actions: unshuffle(data.subarray((words + values) * 4)),
          };
        }
        pos += length;
      }
      throw Error("missing bank");
    }
    const flop = bank(0, 0, 6461, 26838),
      turn = bank(46, 0, 28329, 122262),
      river = bank(46, 6, 59143);
    const [oop, ip] = meta.game.hands.map((side) => side.length);
    assert.deepEqual([oop, ip], [259, 238]);
    return {
      meta,
      flop: [policy(flop.mix, 0, oop, 3), policy(flop.mix, 777, ip, 3)],
      turn: [policy(turn.mix, 0, oop, 2), policy(turn.mix, 518, ip, 2)],
      river: [
        policy(river.mix, 0, oop, 2),
        policy(river.mix, 2247, ip, 3),
        policy(river.mix, 2961, oop, 2),
      ],
      rootValue(i: number) {
        return {
          ev: flop.values.readFloatLE(4 * i),
          eq: flop.values.readFloatLE(4 * (oop + ip + i)),
          actionEv: [0, 1, 2].map((a) =>
            flop.actions.readFloatLE(4 * (a * oop + i)),
          ),
        };
      },
    };
  });
}

export function qa(root: string) {
  return readPinned(root, "Q", (raw, read) => {
    const { layout, meta, blocks }: S3 = JSON.parse(raw.toString());
    assert.equal(layout, "policy-lossless-1");
    const [offset, bytes, length, sha] = blocks[0];
    assert.equal(offset, 0);
    const data = unshuffle(zstd(read(8, length, sha), bytes));
    // Turn 2c skips IP 2c6c. River 2h skips both OOP and five IP
    // board-blocked lanes. No other private lane is suppressed.
    return {
      meta,
      flop: [policy(data, 200, 16, 1), policy(data, 152, 24, 2)],
      turn: [policy(data, 26160, 16, 2), policy(data, 26192, 24, 1, 1)],
      river: [
        policy(data, 216, 16, 1, 2),
        policy(data, 230, 24, 2, 5),
        policy(data, 268, 16, 2, 2),
      ],
    };
  });
}
export function qaWindow(root: string, tag: "M" | "G") {
  return readPinned(root, tag, (raw, read) => {
    const {
      layout,
      meta,
      blocks,
      nodes,
    }: S3 & {
      meta: {
        constraintEvidence?: { referenceJointMass: number[] };
        nodeLock: LockQuality;
      };
      nodes: { actor: Seat; actions: string[]; path: number[] }[];
    } = JSON.parse(raw.toString());
    assert.equal(layout, "policy-explicit-river-window/1");
    let pos = 8;
    const river = blocks.map(([index, bytes, length, sha]) => {
      const node = nodes[index];
      const data = zstd(read(pos, length, sha), bytes);
      pos += length;
      const n = node.actions.length;
      assert.equal(bytes, 8 * n * meta.game.hands[node.actor].length);
      return meta.game.hands[node.actor].map((_, i) => {
        const row = node.actions.map((_, j) =>
          data.readDoubleLE(8 * (n * i + j)),
        );
        near(sum(row), 1);
        return row;
      });
    });
    assert.deepEqual(
      blocks.map(([i]) => [nodes[i].path, nodes[i].actor, nodes[i].actions]),
      [
        [[], 0, ["check"]],
        [[0], 1, ["check", "bet-to:100"]],
        [[0, 1], 0, ["fold", "call"]],
      ],
    );
    return { meta, river };
  });
}
