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
    contributions: z.array(z.number()),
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
export function listStudySources() {
  return sources.map(({ path, ...source }) => ({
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
) {
  const source = sources.find((v) => v.id === a.sourceId);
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
    return {
      source: listStudySources().find((v) => v.id === source.id)!,
      status: "hash-verified-and-queried" as const,
      combo: a.combo,
      node: result.node,
      actionEvBb: null,
      equity: null,
    };
  } finally {
    reading = false;
    rmSync(temporary, { recursive: true, force: true });
  }
}
