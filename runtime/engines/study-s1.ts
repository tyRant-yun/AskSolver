import { closeSync, lstatSync, openSync, readSync } from "node:fs";
import { createHash } from "node:crypto";
import { inflateSync } from "node:zlib";
import { z } from "zod";
import {
  studyDigest,
  studyMeta,
  studyCombo,
  studyNode,
  type StudyNode,
  type StudyRow,
} from "../../contracts/solver/offline-study.ts";
import { handByCombo } from "../../src/modules/analysis/content.ts";
import type { StudyReader } from "./offline-study-reader.ts";

const size = z
  .number()
  .int()
  .positive()
  .max(1 << 20);
const block = z.tuple([size, size, studyDigest]);
const hands = studyCombo.array().min(1).max(1326);
const savedNode = z.object(studyNode.shape).omit({ eqr: true });
const indexSchema = z.object({
  format: z.literal("riverline-study/1"),
  meta: studyMeta,
  hands: z.tuple([hands, hands]),
  nodes: z.array(z.tuple([z.unknown(), block.array().max(28)])),
});
const row = z.object({
  combo: studyCombo,
  reach: z.number().nonnegative(),
  opponentMass: z.number().nonnegative(),
  jointMass: z.number().nonnegative(),
  eq: z.number().nullable(),
  ev: z.number().nullable(),
  strategy: z.number().array().nullable(),
  actionEv: z.number().nullable().array().nullable(),
});
const hash = (b: Buffer) => createHash("sha256").update(b).digest("hex");
function check(x: unknown): asserts x {
  if (!x) throw Error("OFFLINE_ARCHIVE_INVALID");
}
function read(fd: number, start: number, length: number) {
  const buf = Buffer.alloc(length);
  for (let offset = 0; offset < length; ) {
    const got = readSync(fd, buf, offset, length - offset, start + offset);
    check(got);
    offset += got;
  }
  return buf;
}
function ratio(a: number | null, b: number | null, pot: number) {
  return a !== null && b !== null && b * pot > 0 ? a / (b * pot) : null;
}
type RecordAt = {
  node: StudyNode;
  offset: number;
  blocks: z.infer<typeof block>[];
};
const key = (p: StudyNode["path"]) => JSON.stringify(p);
function parseArchive(file: string, digest: string) {
  const fd = openSync(file, "r");
  try {
    const bytes = lstatSync(file).size;
    check(bytes >= 16);
    const footer = read(fd, bytes - 16, 16);
    const length = Number(footer.readBigUInt64LE());
    check(
      footer.toString("ascii", 8) === "RLSTUDY1" &&
        length > 0 &&
        length <= Math.min(bytes - 16, 64 << 20),
    );
    const manifest = read(fd, bytes - 16 - length, length);
    check(hash(manifest) === digest);
    const data = indexSchema.parse(JSON.parse(manifest.toString("utf8")));
    const records = new Map<string, RecordAt>();
    let offset = 0;
    const pages = data.hands.map((h) => Math.ceil(h.length / 100));
    for (const [raw, blocks] of data.nodes) {
      const basic = savedNode.parse(raw);
      const node = studyNode.parse({
        ...basic,
        eqr: basic.ev.map((ev, i) => ratio(ev, basic.eq[i], basic.potBb)),
      });
      const id = key(node.path);
      check(
        !records.has(id) &&
          blocks.length === pages[0] + pages[1] &&
          node.gameId === data.meta.gameId,
      );
      records.set(id, { node, blocks, offset });
      for (const b of blocks) offset += b[0];
    }
    check(
      offset === bytes - 16 - length &&
        records.size === data.meta.provenance.nodes,
    );
    const root = records.get("[]")?.node;
    check(root && key(root.board) === key(data.meta.game.board));
    let count = 0;
    for (const { node } of records.values()) {
      const next =
        node.kind === "chance"
          ? [..."23456789TJQKA"]
              .flatMap((r) => [..."cdhs"].map((s) => r + s))
              .filter((c) => !node.board.includes(c))
          : node.actions.map((_, i) => i);
      for (const step of next) {
        const child = records.get(key([...node.path, step]));
        check(
          child &&
            key(child.node.board) ===
              key(
                typeof step === "string" ? [...node.board, step] : node.board,
              ),
        );
        count++;
      }
    }
    check(count === records.size - 1);
    return { root, meta: data.meta, records, pages, hands: data.hands };
  } finally {
    closeSync(fd);
  }
}
function range(node: StudyNode, rows: StudyRow[], seat: number) {
  const jointMass = rows.reduce((t, r) => t + r.jointMass, 0);
  const groups = new Map<string, StudyRow[]>();
  for (const r of rows) {
    const group = groups.get(r.handClass) ?? [];
    group.push(r);
    groups.set(r.handClass, group);
  }
  const classes = Object.fromEntries(
    [...groups].map(([name, g]) => {
      const mass = g.reduce((t, r) => t + r.jointMass, 0);
      const avg = (get: (r: StudyRow) => number | null) => {
        let sum = 0,
          den = 0;
        for (const r of g) {
          const v = get(r);
          if (v !== null) {
            den += r.jointMass;
            sum += v * r.jointMass;
          }
        }
        return den ? sum / den : null;
      };
      const ev = avg((r) => r.ev),
        eq = avg((r) => r.eq);
      return [
        name,
        {
          ev,
          eq,
          eqr: ratio(ev, eq, node.potBb),
          combos: g.map((r) => r.combo),
          jointMass: mass,
          share: jointMass ? mass / jointMass : null,
          frequencies:
            seat === node.actor && mass
              ? node.actions.map((_, i) => avg((r) => r.strategy?.[i] ?? null))
              : null,
        },
      ];
    }),
  );
  return { node, seat, jointMass, rows, classes };
}
function stamp(file: string) {
  const s = lstatSync(file, { bigint: true });
  check(s.isFile());
  return [s.ino, s.dev, s.size, s.ctimeNs, s.mtimeNs].join(":");
}
// CPU S1 files share the ordinary Study interface, without requiring a
// Python installation in the desktop reader. Keep only one manifest hot.
let hot: { id: string; index: ReturnType<typeof parseArchive> } | undefined;
export class StudyS1 {
  private original: string;
  private closed = false;
  constructor(readonly entry: StudyReader["entry"]) {
    this.original = stamp(entry.archive);
  }
  available() {
    try {
      return !this.closed && stamp(this.entry.archive) === this.original;
    } catch {
      return false;
    }
  }
  async close() {
    this.closed = true;
    if (hot?.id === this.entry.manifestSha256) hot = undefined;
  }
  private index() {
    check(this.available());
    const id = this.entry.manifestSha256;
    if (hot?.id !== id)
      hot = { id, index: parseArchive(this.entry.archive, id) };
    return hot.index;
  }
  async request<T>(
    schema: z.ZodType<T>,
    q: Parameters<StudyReader["request"]>[1],
  ) {
    const index = this.index();
    if (q.op === "meta") return schema.parse(index.meta);
    const record = index.records.get(key(q.path ?? []));
    check(record);
    const { node, blocks } = record;
    if (q.op === "node") return schema.parse(node);
    if (q.op === "chance") {
      check(node.kind === "chance");
      const cards = [..."23456789TJQKA"]
        .flatMap((r) => [..."cdhs"].map((s) => r + s))
        .filter((c) => !node.board.includes(c))
        .map((card) => {
          const child = index.records.get(key([...node.path, card]));
          check(child);
          return {
            card,
            probability: node.absoluteReach
              ? child.node.absoluteReach / node.absoluteReach
              : null,
          };
        });
      return schema.parse({ node, cards });
    }
    const seat = q.seat;
    check(seat === 0 || seat === 1);
    const fd = openSync(this.entry.archive, "r");
    try {
      const rows: StudyRow[] = [];
      let pos = record.offset;
      const start = seat ? index.pages[0] : 0;
      for (let i = 0; i < start + index.pages[seat]; i++) {
        const [len, rawLen, digest] = blocks[i];
        if (i >= start) {
          const data = read(fd, pos, len);
          check(hash(data) === digest);
          const raw = inflateSync(data, { maxOutputLength: rawLen });
          check(raw.length === rawLen);
          for (const r of row
            .array()
            .max(100)
            .parse(JSON.parse(raw.toString("utf8")))) {
            const c = r.combo;
            check(c === index.hands[seat][rows.length]);
            const blocked =
              node.board.includes(c.slice(0, 2)) ||
              node.board.includes(c.slice(2));
            check(!blocked || (!r.reach && !r.jointMass));
            check(
              Math.abs(r.reach * r.opponentMass - r.jointMass) <=
                1e-6 * Math.max(1, r.jointMass),
            );
            check(r.jointMass ? r.ev !== null : r.ev === null && r.eq === null);
            if (node.actor === seat && !blocked) {
              check(
                r.strategy &&
                  r.strategy.length === node.actions.length &&
                  Math.abs(r.strategy.reduce((s, w) => s + w, 0) - 1) <= 1e-5,
              );
              if (r.jointMass)
                check(
                  r.actionEv?.length === node.actions.length &&
                    r.actionEv.every((v) => v !== null),
                );
            } else if (node.actor !== seat) check(!r.strategy && !r.actionEv);
            const best =
              r.actionEv?.length && r.actionEv.every((v) => v !== null)
                ? Math.max(...r.actionEv)
                : null;
            rows.push({
              ...r,
              blocked,
              handClass:
                handByCombo[c] ?? handByCombo[c.slice(2) + c.slice(0, 2)],
              eqr: ratio(r.ev, r.eq, node.potBb),
              bestEvBb: best,
              actionLossBb:
                best !== null && r.actionEv
                  ? r.actionEv.map((v) => best - v!)
                  : null,
              strategyLossBb:
                best !== null && r.ev !== null
                  ? Math.max(0, best - r.ev)
                  : null,
            });
          }
        }
        pos += len;
      }
      check(rows.length === index.hands[seat].length && this.available());
      return schema.parse(range(node, rows, seat));
    } finally {
      closeSync(fd);
    }
  }
}
