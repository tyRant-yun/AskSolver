import { z } from "zod";
import {
  effectiveSnapshotRanges,
  inputFingerprint,
  parseRangeSnapshot,
  rangeSnapshotId,
  type RangeSnapshot,
} from "./studio-snapshot.ts";

const identity = z.string().regex(/^[0-9a-f]{64}$/);
const input = z.strictObject({
  snapshot: z.unknown(),
  snapshotId: identity,
  board: z
    .array(z.string().regex(/^[2-9TJQKA][cdhs]$/))
    .min(3)
    .max(5),
});
export const analysisFormat = "asksolver.range-analysis/1";
const file = input.extend({ format: z.literal(analysisFormat), identity });

// This receipt proves input equality only. Never embed hole-card choices,
// calculated equities, a bot policy or a model verdict in a practice request.
export async function makeAnalysisSource(
  value: RangeSnapshot,
  board: readonly string[],
) {
  const snapshot = parseRangeSnapshot(value);
  if (board.length < 3 || board.length > 5) throw Error("range-analysis-board");
  const cards = [...board];
  effectiveSnapshotRanges(snapshot, cards);
  const snapshotId = await rangeSnapshotId(snapshot);
  return {
    format: analysisFormat as typeof analysisFormat,
    snapshot,
    snapshotId,
    board: cards,
    identity: await inputFingerprint([analysisFormat, snapshotId, cards]),
  };
}

export async function readAnalysisSource(source: unknown) {
  try {
    const parsed = input.parse(source);
    const snapshot = parseRangeSnapshot(parsed.snapshot);
    if ((await rangeSnapshotId(snapshot)) !== parsed.snapshotId)
      throw Error("identity");
    effectiveSnapshotRanges(snapshot, parsed.board);
    return { json: JSON.stringify(snapshot), board: parsed.board };
  } catch {
    throw Error("range-analysis-source");
  }
}

export async function readRangeFile(
  text: string,
): Promise<{ json: string; board?: string[] }> {
  if (text.length > 512 * 1024) throw Error("range-snapshot-size");
  const data = JSON.parse(text);
  if (data?.format !== analysisFormat) {
    parseRangeSnapshot(data);
    return { json: text };
  }
  const result = file.safeParse(data);
  if (!result.success) throw Error("range-analysis-source");
  const { format, identity, snapshotId, board, snapshot } = result.data;
  if (identity !== (await inputFingerprint([format, snapshotId, board])))
    throw Error("range-analysis-source");
  return readAnalysisSource({ snapshot, snapshotId, board });
}
