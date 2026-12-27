import { z } from "zod";
import { storageTargetIntent } from "../../../contracts/solver/storage-target.ts";
const digest=z.string().regex(/^[0-9a-f]{64}$/);
const unavailable=z.strictObject({id:z.uuid(),kind:z.literal("unavailable"),reason:z.enum(["source-version","invalid-record"])});
const cpuSchema=z.union([unavailable,z.object({id:z.uuid(),kind:z.undefined().optional(),name:z.string(),mode:z.string(),targetIntent:storageTargetIntent.optional(),frozenSourceSha256:digest,cleanupPending:z.boolean()})]);
const gpuSchema=z.union([unavailable,z.object({id:z.uuid(),profile:z.string(),nodes:z.number().int().positive(),kind:z.enum(["native-source","written-candidate"])})]);
export const published=z.object({study:digest,status:z.literal("registered-open-failed").optional(),cleanupPending:z.boolean().optional()});
const publicationSchema=z.union([z.null(),z.object({blocked:z.literal(true),reason:z.literal("untrusted-publication-journal")}),z.object({id:z.uuid(),manifestSha256:digest,board:z.array(z.string()).max(5),source:z.unknown().optional(),profile:z.string().nullable(),blocked:z.boolean()})]);
export const cpuJobSchema=z.object({id:z.uuid(),stage:z.string(),key:digest.optional(),message:z.string().optional()});
export type CpuRecovery=z.infer<typeof cpuSchema>;
export type GpuRecovery=z.infer<typeof gpuSchema>;
export type Publication=z.infer<typeof publicationSchema>;
export type Catalog={cpu:CpuRecovery[];gpu:GpuRecovery[];publication:Publication;failures:string[]};
export function inspectRecoveryCatalog(cpu:unknown,gpu:unknown,publication:unknown):Catalog{
  const failures:string[]=[];
  function collect<T>(value:unknown,schema:z.ZodType<T>,label:string){
    const ready:T[]=[];
    if(Array.isArray(value))for(const raw of value){
      const row=schema.safeParse(raw);
      if(row.success)ready.push(row.data);
    }
    if(!Array.isArray(value)||value.length!==ready.length)failures.push(label);
    return ready;
  }
  const c=collect(cpu,cpuSchema,"CPU"),g=collect(gpu,gpuSchema,"GPU"),p=publicationSchema.safeParse(publication);
  if(!p.success)failures.push("Publication");
  return {cpu:c,gpu:g,publication:p.success?p.data:null,failures};
}
const supported=(profile:string|undefined|null)=>profile==="policy-lossless-1";
export function canRestoreCpu(row:CpuRecovery){return row.kind!=="unavailable"&&supported(row.targetIntent?.profile)&&!row.cleanupPending;}
export function canRestoreGpu(row:GpuRecovery){return row.kind!=="unavailable"&&supported(row.profile);}
export function canRestorePublication(row:Publication){return !!row&&"id" in row&&!row.blocked&&row.profile==="fixed-policy-lazy/1";}
