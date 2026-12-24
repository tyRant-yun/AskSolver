import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { mkdir, rm, stat } from "node:fs/promises";
import { z } from "zod";
import { studyDigest } from "../../contracts/solver/offline-study.ts";
import type { FullLibrary } from "./resident-full.ts";

export const reducedMode = z.enum(["compact", "standard"]);
type Mode = z.infer<typeof reducedMode>;
type Source = {
  manifestSha256: string; inputSha256: string; buildSha256: string;
  board: string[]; pot: number; algorithm: string; publicNodes: number; gpu: { rounds: number };
};
const error = z.number().nonnegative().finite();
const result = z.object({
  mode: reducedMode, manifestSha256: studyDigest, sourceManifestSha256: studyDigest,
  gameId: studyDigest, nodes: z.number().int().positive(), archiveBytes: z.number().int().positive(),
  maximumError: z.object({strategy:error, normalization:error, evBb:error, eq:error, actionEvBb:error}),
  verified: z.object({
    storageMode: reducedMode, scope:z.literal("complete-tree"), gameId:studyDigest,
    board:z.array(z.string().regex(/^[2-9TJQKA][cdhs]$/)).length(3),
    encoding:z.enum(["river-positive-simplex/1","river-positive-simplex/2"]),
    source:z.object({manifestSha256:studyDigest,inputSha256:studyDigest,algorithm:z.string(),
      rounds:z.number().int(),nodes:z.number().int()}),
  }),
});

// This is an independent archive. Never use its quantized river policy as the
// exact-RLP sidecar against which live action frequencies are checked.
export async function archiveReducedPolicy(lib: FullLibrary, source: Source, mode: Mode,
  encode: (out: string, cancelFile: string) => Promise<unknown>) {
  const id = randomUUID();
  const archive = join(lib.catalog.library, id + ".rls");
  const job = join(lib.catalog.home, "jobs", id);
  const release = lib.acquire(job);
  try {
    await mkdir(job, {recursive:true});
    const r = result.parse(await encode(archive, join(job, "cancel")));
    const v = r.verified, p = v.source;
    if (JSON.stringify(v.board) !== JSON.stringify(source.board) || mode !== r.mode || mode !== v.storageMode || r.gameId !== v.gameId ||
        v.encoding !== (mode === "compact" ? "river-positive-simplex/2" : "river-positive-simplex/1") ||
        source.manifestSha256 !== r.sourceManifestSha256 || p.manifestSha256 !== source.manifestSha256 ||
        p.inputSha256 !== source.inputSha256 || p.algorithm !== source.algorithm ||
        p.rounds !== source.gpu.rounds || p.nodes !== source.publicNodes || r.nodes !== p.nodes ||
        (await stat(archive)).size !== r.archiveBytes) throw Error("CUDA_EVAL_BINDING_FAILED");
    // Strength/BR from the trained policy is not a score of the decoded one.
    lib.catalog.publishGpu(id, {
      mode, manifestSha256:r.manifestSha256, gameId:r.gameId, nodes:r.nodes, archiveBytes:r.archiveBytes,
      board:v.board, pot:source.pot, source:"GPU", pipeline:"gpu-frozen-policy-to-s3/1", inputSha256:p.inputSha256,
      sourceManifestSha256:p.manifestSha256, sourceBuildSha256:source.buildSha256, rounds:p.rounds,
      strategyEncoding:v.encoding, maximumError:r.maximumError,
    }, "GPU · " + (mode === "compact" ? "精简" : "标准") + "整树研究");
    try { await lib.open(r.manifestSha256); }
    catch { throw Error("CUDA_FULL_SAVED"); }
    return {study:r.manifestSha256, mode, archiveBytes:r.archiveBytes, maximumError:r.maximumError};
  } finally {
    try {
      if (!lib.catalog.ownsPublication(id)) await rm(archive,{force:true});
    } finally {
      try { await rm(job,{recursive:true,force:true}); } finally { release(); }
    }
  }
}
