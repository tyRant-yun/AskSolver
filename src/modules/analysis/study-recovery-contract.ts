import { z } from "zod";
import { storageTargetIntent } from "../../../contracts/solver/storage-target.ts";
const digest=z.string().regex(/^[0-9a-f]{64}$/);
const cpuSchema=z.array(z.object({id:z.uuid(),name:z.string(),mode:z.string(),targetIntent:storageTargetIntent.optional(),frozenSourceSha256:digest,cleanupPending:z.boolean()}));
const gpuSchema=z.array(z.object({id:z.uuid(),profile:z.string(),nodes:z.number().int().positive(),kind:z.enum(["native-source","written-candidate"])}));
export const published=z.object({study:digest});
const publicationSchema=z.union([z.null(),z.object({blocked:z.literal(true),reason:z.literal("untrusted-publication-journal")}),z.object({id:z.uuid(),manifestSha256:digest,board:z.array(z.string()).max(5),source:z.unknown().optional(),profile:z.string().nullable(),blocked:z.boolean()})]);
export const cpuJobSchema=z.object({id:z.uuid(),stage:z.string(),key:digest.optional(),message:z.string().optional()});
export type CpuRecovery=z.infer<typeof cpuSchema>[number];
export type GpuRecovery=z.infer<typeof gpuSchema>[number];
export type Publication=z.infer<typeof publicationSchema>;
export type Catalog={cpu:CpuRecovery[];gpu:GpuRecovery[];publication:Publication;failures:string[]};
export function inspectRecoveryCatalog(cpu:unknown,gpu:unknown,publication:unknown):Catalog{
  const c=cpuSchema.safeParse(cpu),g=gpuSchema.safeParse(gpu),p=publicationSchema.safeParse(publication);
  return {cpu:c.success?c.data:[],gpu:g.success?g.data:[],publication:p.success?p.data:null,failures:[...(!c.success?["CPU"]:[]),...(!g.success?["GPU"]:[]),...(!p.success?["Publication"]:[])]};
}
const supported=(profile:string|undefined|null)=>profile==="policy-lossless-1";
export function canRestoreCpu(row:CpuRecovery){return supported(row.targetIntent?.profile)&&!row.cleanupPending;}
export function canRestoreGpu(row:GpuRecovery){return supported(row.profile);}
export function canRestorePublication(row:Publication){return !!row&&"id" in row&&!row.blocked&&row.profile==="fixed-policy-lazy/1";}
