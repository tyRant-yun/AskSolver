import { createHash } from "node:crypto";
import { open } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";

const magic = Buffer.from("RLFP32V1");
const footerBytes = 32 + 8 + magic.length;
const manifestLimit = 2 ** 22;
const envelopeSchema = z.object({
  format: z.literal("riverline-resident-policy/1"),
  outcome: z.literal("complete"),
  input: z.string(),
  banks: z.array(z.unknown()),
  summary: z.record(z.string(), z.unknown()),
}).strict();
const reject = (): never => { throw Error("CUDA_REOPEN_FAILED"); };

// JSON.parse alone overwrites duplicate keys, unlike the pinned Python parser.
// Count key tokens in the original valid JSON, accounting for quoted escapes,
// and keys in the parsed tree: any lost key makes the source ambiguous.
export function parseReplayJson(raw: Buffer | string): unknown {
  const text = typeof raw === "string" ? raw : raw.toString("utf8");
  if (typeof raw !== "string" && !Buffer.from(text).equals(raw)) reject();
  try {
    const value: unknown = JSON.parse(text);
    const tokens = text.match(/"(?:[^"\\]|\\.)*"|:/gu) ?? [];
    const keyCount = (v: unknown): number => {
      if (Array.isArray(v)) return v.reduce((n, child) => n + keyCount(child), 0);
      if (v && typeof v === "object") return Object.values(v).reduce<number>((n, child) => n + 1 + keyCount(child), 0);
      return 0;
    };
    if (tokens.filter(token => token === ":").length !== keyCount(value)) reject();
    return value;
  } catch { return reject(); }
}

export function assertSameReplayInput(raw: Buffer, rebuilt: string) {
  if (!isDeepStrictEqual(parseReplayJson(raw), parseReplayJson(rebuilt))) reject();
}

// Replay only consumes the embedded game, not the policy banks. Authenticate
// its bounded trailer against the selected manifest, then compare the stored
// wire and receipt. This deliberately does not claim a full policy audit.
export async function replaySourceSummary(path: string, id: string, wire: Buffer) {
  try {
    const file = await open(path, "r");
    try {
      const before = await file.stat();
      if (!before.isFile() || before.size < footerBytes) reject();
      const read = async (size: number, position: number) => {
        const bytes = Buffer.alloc(size);
        let offset = 0;
        while (offset < size) {
          const { bytesRead } = await file.read(bytes, offset, size - offset, position + offset);
          if (!bytesRead) reject();
          offset += bytesRead;
        }
        return bytes;
      };
      const footerStart = before.size - footerBytes;
      const footer = await read(footerBytes, footerStart);
      const size = footer.readBigUInt64LE(32);
      if (!footer.subarray(40).equals(magic) || footer.subarray(0,32).toString("hex") !== id ||
          size <= 0n || size > BigInt(Math.min(footerStart, manifestLimit))) reject();
      const bytes = await read(Number(size), footerStart - Number(size));
      if (createHash("sha256").update(bytes).digest("hex") !== id) reject();
      const m = envelopeSchema.parse(parseReplayJson(bytes));
      if (!Buffer.from(m.input).equals(wire)) reject();
      const after = await file.stat();
      if (before.size !== after.size || before.mtimeMs !== after.mtimeMs) reject();
      return { ...m.summary, manifestSha256: id };
    } finally { await file.close(); }
  } catch { return reject(); }
}
