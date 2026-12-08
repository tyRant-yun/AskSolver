import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { z } from "zod";

// Explicit local allowlist. Discovery never opens every large source or user workspace.
const sources = [
  {
    id: "cfr-old-100bb-limp",
    name: "HU 100bb · 2.5x / Limp 原始来源",
    path: resolve(
      ".data/reference-candidates/pio-pack3-20261130/raw/100bb_25x_Limp.cfr",
    ),
    sha256: "2ee5511cefb6fd95023a569aaec25b8abc54095c3ecbf96238665dd6619f1e57",
    bytes: 78893454,
  },
];
export const sourceNodeSchema = z
  .object({
    path: z.array(z.number().int().nonnegative()),
    offset: z.number().int(),
    kind: z.string(),
    boardRaw: z.array(z.number().int().min(0).max(51)),
    contributions: z.tuple([z.number(), z.number(), z.number()]),
    childCount: z.number().int(),
    nextChildStart: z.number().int().nullable(),
    strategyStorage: z.string(),
    policySemanticsCertified: z.literal(false),
    children: z.array(
      z
        .object({
          child: z.number().int(),
          action: z.string(),
          offset: z.number().int(),
          contributions: z.tuple([z.number(), z.number(), z.number()]),
          strategy: z
            .object({
              candidateProbability: z.number().min(0).max(1).nullable(),
            })
            .passthrough()
            .optional(),
        })
        .passthrough(),
    ),
  })
  .passthrough();
type SourceDefinition = (typeof sources)[number];
export function listStudySources(
  registry: readonly SourceDefinition[] = sources,
) {
  return registry.map(({ path, ...source }) => ({
    ...source,
    kind: "cfr-candidate" as const,
    status: existsSync(path) ? "present-unverified" : "missing",
    rules: "HU NLHE",
    positions: "BB/OOP, SB/IP",
    depthBb: 100,
    rake: "unidentified",
    quality: "candidate-policy-not-certified",
    coverage: "saved branches only; some future strategy arrays omitted",
    capabilities: ["node-navigation", "candidate-combo-frequency"],
    missing: [
      "certified action EV",
      "certified equity",
      "full future strategy",
    ],
  }));
}
let reading = false;
export async function queryStudySource(
  binary: string,
  directory: string,
  a: {
    sourceId: string;
    path: number[];
    combo: string;
    childStart: number;
  },
  registry: readonly SourceDefinition[] = sources,
) {
  const source = registry.find((v) => v.id === a.sourceId);
  if (!source) throw Error("UNSUPPORTED_INPUT: 未登记的来源");
  if (!existsSync(source.path))
    throw Error("ARTIFACT_INCOMPLETE: 来源原件缺失");
  if (reading) throw Error("RESOURCE_LIMIT: 来源读取器忙，请稍后重试");
  reading = true;
  const temporary = mkdtempSync(join(directory, "source-query-"));
  try {
    const request = join(temporary, "request.json");
    writeFileSync(
      request,
      JSON.stringify({
        expectedSha256: source.sha256,
        queries: [{ path: a.path, hand: a.combo, childStart: a.childStart }],
      }),
    );
    const output = await new Promise<string>((accept, reject) => {
      execFile(
        binary,
        ["query-cfr", source.path, request],
        { timeout: 15000, maxBuffer: 256 * 1024, windowsHide: true },
        (error, stdout, stderr) =>
          error
            ? reject(Error(`ARTIFACT_INCOMPLETE: ${stderr || error.message}`))
            : accept(stdout),
      );
    });
    const data = z
      .object({
        schema: z.literal("riverline-cfr-source/1"),
        sha256: z.literal(source.sha256),
        bytes: z.literal(source.bytes),
        bigBlindSourceChips: z.number().positive(),
        stackSourceChips: z.number().positive(),
        queries: z
          .array(
            z.discriminatedUnion("ok", [
              z.object({ ok: z.literal(true), node: sourceNodeSchema }),
              z.object({ ok: z.literal(false), error: z.string() }),
            ]),
          )
          .length(1),
      })
      .passthrough()
      .parse(JSON.parse(output));
    const result = data.queries[0];
    if (!result.ok) throw Error(`UNSUPPORTED_INPUT: ${result.error}`);
    const n = result.node;
    const actor: 0 | 1 | null =
      n.kind === "BB/OOP" ? 0 : n.kind === "SB/IP" ? 1 : null;
    const actionName = (child: (typeof n.children)[number]) => {
      if (child.action === "check") return "Check";
      if (child.action === "fold") return "Fold";
      if (child.action === "call" || child.action === "limp") return "Call";
      if (actor !== null && ["raise", "bet", "all-in"].includes(child.action)) {
        const scaled =
          (child.contributions[actor] * 100) / data.bigBlindSourceChips;
        if (Math.abs(scaled - Math.round(scaled)) > 1e-7)
          throw Error("UNSUPPORTED_INPUT: 来源金额无法无损换算centibb");
        return `${child.action === "raise" ? "Raise" : child.action === "bet" ? "Bet" : "AllIn"}(${Math.round(scaled)})`;
      }
      return child.action;
    };
    const node = {
      path: n.path,
      board: n.boardRaw.map(
        (code) => "23456789TJQKA"[Math.floor(code / 4)] + "cdhs"[code % 4],
      ),
      kind: actor !== null ? "decision" : n.kind,
      actor,
      position: n.kind,
      potBb:
        n.contributions.reduce((a, b) => a + b, 0) / data.bigBlindSourceChips,
      investedBb: n.contributions
        .slice(0, 2)
        .map((v) => v / data.bigBlindSourceChips),
      stackBb: n.contributions
        .slice(0, 2)
        .map((v) => (data.stackSourceChips - v) / data.bigBlindSourceChips),
      childCount: n.childCount,
      nextChildStart: n.nextChildStart,
      strategyStorage: n.strategyStorage,
      policySemanticsCertified: n.policySemanticsCertified,
      children: n.children.map((v) => ({
        child: v.child,
        action: actionName(v),
        sourceAction: v.action,
        candidateProbability: v.strategy?.candidateProbability ?? null,
      })),
    };
    return {
      source: listStudySources(registry).find((v) => v.id === source.id)!,
      status: "hash-verified-and-queried" as const,
      combo: a.combo,
      node,
      actionEvBb: null,
      equity: null,
    };
  } finally {
    reading = false;
    rmSync(temporary, { recursive: true, force: true });
  }
}
