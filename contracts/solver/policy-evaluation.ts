import {z} from "zod";
import {studyDigest} from "./offline-study.ts";

export const policyEvaluationToken=z.string().regex(/^[a-f0-9]{32}$/);
export const policyMetricReadiness=z.object({
  equity:z.enum(["deferred","ready","unavailable"]),
  ev:z.enum(["deferred","ready","unavailable"]),
  "action-ev":z.enum(["deferred","ready","unavailable","not-applicable"]),
}).strict();
export const policyBankProgress=z.object({
  completed:z.number().int().nonnegative().safe(),
  total:z.number().int().nonnegative().safe(),
}).strict().refine(p=>p.completed<=p.total);
export const rootActions=z.enum(["start-root","status","pause","resume","cancel"]);
export type RootAction=z.infer<typeof rootActions>;
export const policyRootState=z.object({
  status:z.enum(["idle","queued","running","paused","cancelled","complete","error","resource-limit","evicted"]),
  jobId:policyEvaluationToken.nullable(),
  archiveSha256:studyDigest,
  physicalPath:z.tuple([]),
  evaluatorSha256:studyDigest.nullable(),
  bankProgress:policyBankProgress,
  error:z.string().nullable(),
  readiness:policyMetricReadiness,
}).strict().superRefine((s,ctx)=>{
  const deferred=Object.values(s.readiness).every(v=>v==="deferred");
  if((s.status==="idle"&&(s.jobId!==null||s.evaluatorSha256!==null||s.bankProgress.total!==0||s.error!==null))||
     (s.status!=="idle"&&(s.jobId===null||s.evaluatorSha256===null))||
     (s.status!=="complete"&&!deferred))
    ctx.addIssue({code:z.ZodIssueCode.custom,message:"Inconsistent root evaluation readiness"});
});
export type RootState=z.infer<typeof policyRootState>;
