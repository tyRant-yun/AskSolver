import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { studyDigest } from "../../contracts/solver/offline-study.ts";
import { frozenPolicySource } from "../../contracts/solver/storage-target.ts";
import { archivePublicationIdentity, type PublicationIdentity, regular } from "../analysis/managed-studies.ts";
import { PolicyArchiveReader, type PolicyHost } from "./policy-archive-reader.ts";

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
    const meta=reader.meta,p=meta.provenance,root=await reader.node([]);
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
