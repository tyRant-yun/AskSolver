import type { z } from "zod";
import type { generalPostflopInputSchema } from "../../contracts/solver/general-postflop.ts";

export type IndependentArchiveReceipt = {
  jobId:string;attempt:number;street:"river"|"turn"|"flop"|"flop-factored";specHash:string;sourceCommit:string;
  engineSha256:string;archiveSha256:string;maxMemoryBytes:number;timeoutMs:number;
  sourceInputHash:string;rounds:number;halfNashConvCbb:number;
};
export type IndependentInputIdentity={
  input:z.infer<typeof generalPostflopInputSchema>;
  identity:{jobId:string;attempt:number};
};
export type IndependentArchiveRequest=IndependentInputIdentity & {
  receipt:IndependentArchiveReceipt;outputRoot?:string;archiveBytes?:Buffer;
};
export function solveIndependentSchema8(request:IndependentInputIdentity & {
  installRoot:string;pin:{sourceCommit:string;manifestSha256:string};
  outputRoot:string;signal?:AbortSignal;workbenchFlop?:boolean;onProgress?:(progress:string)=>void;
}):Promise<IndependentArchiveReceipt>;
export function readIndependentSchema8Archive(request:IndependentInputIdentity & {outputRoot:string}):Buffer;
