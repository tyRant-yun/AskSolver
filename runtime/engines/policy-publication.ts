import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { studyDigest } from "../../contracts/solver/offline-study.ts";
import { frozenPolicySource,storageTargetIntent,type StorageTargetIntent } from "../../contracts/solver/storage-target.ts";
import { archivePublicationIdentity, type managedStudies, type PublicationIdentity, regular } from "../analysis/managed-studies.ts";
import { importBudget, resourceMessage } from "../desktop-import.ts";
import { DesktopResourceError, type DesktopGrant, type DesktopPlatform } from "../desktop-platform.ts";
import { PolicyArchiveReader, verifyPolicyImport, type PolicyHost } from "./policy-archive-reader.ts";

/** Reserve the independent copy and one dedicated verifier before writing.
 * The catalog rechecks the source and available space after queueing. */
export async function exportManagedPolicy(
  catalog: Pick<ReturnType<typeof managedStudies>, "prepareExport">,
  key: string,
  host: PolicyHost,
  platform?: Pick<DesktopPlatform, "run">,
  closing?: AbortSignal,
) {
  const plan = catalog.prepareExport(key);
  if (!canAuthenticateManagedPolicyPublication(host, plan.receipt)) throw Error("POLICY_EXPORT_REQUIRED");
  const execute = async (signal = closing, grant?: DesktopGrant) => {
    signal?.throwIfAborted();
    const verifier = {
      ...host, readers: undefined, transfer: { signal, track: grant?.track, watchRead: grant?.watchRead },
    };
    return plan.run(p => authenticateManagedPolicyPublication(verifier, p.archive, p.receipt), signal);
  };
  try {
    if (!platform) return await execute();
    return await platform.run({
      kind: "verify", priority: "normal", interruptible: true, budget: importBudget(plan.bytes), signal: closing,
    }, execute);
  } catch (error) {
    if (error instanceof DesktopResourceError) throw Error(resourceMessage(error));
    const code = (error as NodeJS.ErrnoException)?.code;
    if (code === "ENOSPC" || code === "EDQUOT")
      throw Error("导出未完成，请检查可用空间后重试");
    throw error;
  }
}

const frozenReceipt = z.object({
  analysisProfile:z.literal("fixed-policy-lazy/1"),mode:z.literal("compact"),
  manifestSha256:studyDigest,gameId:studyDigest,board:z.array(z.string()),
  nodes:z.number().int().positive(),archiveBytes:z.number().int().positive(),
  frozenSource:frozenPolicySource,frozenSourceSha256:studyDigest,physicalPolicySha256:studyDigest,
});
/** Verify the actual immutable file, not only a worker's reported path. Fresh
 * publication needs a bounded index/root check; uncertain journal recovery
 * additionally performs full authenticated strategy decode, never EV replay. */
export async function authenticateFrozenPolicyPublication(host:PolicyHost,archive:string,raw:unknown,full:boolean):Promise<PublicationIdentity>{
  const r=frozenReceipt.parse(raw),before=archivePublicationIdentity(archive);
  if(regular(archive)!==r.archiveBytes)throw Error("POLICY_PUBLICATION_BINDING");
  const reader=await PolicyArchiveReader.open(host,{archive,manifestSha256:r.manifestSha256,label:"publication"},600_000);
  try{
    const meta=reader.meta;
    if(meta.sourceKind==="locked-river-window/1")throw Error("POLICY_PUBLICATION_BINDING");
    const p=meta.provenance,root=await reader.node([]);
    if(meta.gameId!==r.gameId||meta.storageMode!==r.mode||p.nodes!==r.nodes||
       !isDeepStrictEqual(meta.game.board,r.board)||root.gameId!==r.gameId||root.path.length||
       root.kind!=="decision"||!root.actions.length||root.valueStatus!=="deferred"||
       p.frozenSourceSha256!==r.frozenSourceSha256||p.physicalPolicySha256!==r.physicalPolicySha256||
       p.policySha256!==r.physicalPolicySha256||!isDeepStrictEqual(p.frozenSource,r.frozenSource))
      throw Error("POLICY_PUBLICATION_BINDING");
    if(full)await reader.verify();
  }finally{await reader.close();}
  if(!isDeepStrictEqual(before,archivePublicationIdentity(archive)))throw Error("POLICY_PUBLICATION_BINDING");
  return before;
}

const path=z.array(z.union([z.number(),z.string()]));
const windowReceipt=z.object({
  archiveBytes:z.number().int().positive(),mode:z.literal("compact"),manifestSha256:studyDigest,
  gameId:studyDigest,board:z.array(z.string()).length(5),pot:z.number().int().positive(),nodes:z.number().int().positive(),
  analysisProfile:z.literal("fixed-policy-lazy/1"),strategyEncoding:z.literal("normalized-policy-fp64/1"),
  sourceKind:z.literal("locked-river-window/1"),source:z.literal("Node Lock"),layout:z.literal("policy-explicit-river-window/1"),
  referenceStudyId:studyDigest,referenceGameId:studyDigest,referenceContextId:studyDigest,referenceRoot:path,referencePath:path,referencePolicy:z.literal("exact"),referenceEncoding:z.literal("raw-average-fp32"),
  referencePolicySha256:studyDigest,reportSha256:studyDigest,logicalPolicySha256:studyDigest,constraintSha256:studyDigest,lockMode:z.enum(["response","equilibrium"]),
});
const importedReceipt=z.object({publicationOrigin:z.literal("policy-import/1"),
  analysisProfile:z.literal("fixed-policy-lazy/1"),mode:z.literal("compact"),
  manifestSha256:studyDigest,gameId:studyDigest,board:z.array(z.string()),
  nodes:z.number().int().positive(),archiveBytes:z.number().int().positive(),
  sourceKind:z.string(),strategyEncoding:z.string(),jobId:z.uuid().optional(),
}).passthrough();
function imported(raw:unknown){
  return typeof raw==="object"&&raw!==null&&"publicationOrigin" in raw;
}
function wire(raw:unknown){return JSON.parse(JSON.stringify(raw));}
/** Import proves the foreign archive's strategy identity, not a local
 * frozen-source execution/lease. Recovery must use the same actual decoder. */
export async function authenticatePolicyImport(host:PolicyHost,archive:string,manifestSha256:string){
  const identity=archivePublicationIdentity(archive);
  const actual=await verifyPolicyImport(host,{archive,manifestSha256:studyDigest.parse(manifestSha256),label:"verified policy transfer"});
  const receipt=importedReceipt.parse(wire({...actual,publicationOrigin:"policy-import/1"}));
  if(Number(identity.size)!==receipt.archiveBytes||!isDeepStrictEqual(identity,archivePublicationIdentity(archive)))
    throw Error("POLICY_PUBLICATION_BINDING");
  return {receipt,identity};
}
export function canAuthenticateManagedPolicyPublication(host:PolicyHost|undefined,raw:unknown){
  if(!host)return false;
  if(imported(raw)){
    const r=importedReceipt.safeParse(raw);
    return r.success&&(r.data.sourceKind!=="locked-river-window/1"||!!host.policyWindow);
  }
  if(typeof raw==="object"&&raw!==null&&"sourceKind" in raw&&raw.sourceKind==="locked-river-window/1")
    return !!host.policyWindow&&windowReceipt.safeParse(raw).success;
  return frozenReceipt.safeParse(raw).success;
}
/** Crash recovery must authenticate the actual archive and allocation kind.
 * A derived bounded river window is not a complete physical source. Never
 * dispatch it through the native frozen policy reader or legacy value decoder. */
export async function authenticateManagedPolicyPublication(host:PolicyHost,archive:string,raw:unknown):Promise<PublicationIdentity>{
  if(imported(raw)){
    const {jobId,...expected}=importedReceipt.parse(raw);
    const verified=await authenticatePolicyImport(host,archive,expected.manifestSha256);
    if(!isDeepStrictEqual(wire(expected),wire(verified.receipt)))throw Error("POLICY_PUBLICATION_BINDING");
    return verified.identity;
  }
  if(typeof raw==="object"&&raw!==null&&"sourceKind" in raw&&raw.sourceKind==="locked-river-window/1"){
    if(!host.policyWindow)throw Error("POLICY_WINDOW_NOT_ENABLED");
    const r=windowReceipt.parse(raw),before=archivePublicationIdentity(archive);
    const actual=windowReceipt.parse(await verifyPolicyImport(host,{archive,manifestSha256:r.manifestSha256,label:"publication recovery"}));
    if(!isDeepStrictEqual(actual,r)||!isDeepStrictEqual(before,archivePublicationIdentity(archive)))throw Error("POLICY_PUBLICATION_BINDING");
    return before;
  }
  return authenticateFrozenPolicyPublication(host,archive,raw,true);
}

/** The catalog may have committed before the retained-source cleanup marker.
 * Only the matching authenticated strategy, game and target may acknowledge it. */
export function assertRecoveredCpuPolicyTarget(raw:unknown,gameId:string,sourceSha256:string,intent:StorageTargetIntent|undefined){
 const r=z.object({analysisProfile:z.literal("fixed-policy-lazy/1"),gameId:studyDigest,frozenSourceSha256:studyDigest,targetIntent:storageTargetIntent}).safeParse(raw);
 if(!r.success||r.data.gameId!==gameId||r.data.frozenSourceSha256!==sourceSha256||
    !intent||intent.profile!=="policy-lossless-1"||!isDeepStrictEqual(r.data.targetIntent,intent))
   throw Error("CPU_FROZEN_PUBLICATION_MISMATCH");
}
