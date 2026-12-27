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
const measure = z.number().int().nonnegative().safe();
const positive = z.number().int().positive().safe();
const metrics = {required:positive,limit:measure,group:positive.max(49).optional()};
export const policyLimitDetail = z.discriminatedUnion("unit",[
  z.object({unit:z.literal("nodes"),stage:z.literal("attribution"),required:positive,limit:measure,partial:z.literal(true)}).strict(),
  z.object({...metrics,unit:z.literal("cells"),
    stage:z.enum(["flop-total","flop-trunk","turn-bank","turn","river","attribution"]),
    nodes:positive,widths:z.tuple([positive.max(1326),positive.max(1326)]),
    actionSlots:measure,visits:positive,partial:z.literal(true).optional(),
  }).strict(),
  z.object({...metrics,unit:z.literal("bytes"),
    stage:z.enum(["workspace","flop-trunk","turn-bank","turn","river","equity","frontier","result","local","attribution"]),
  }).strict(),
]).refine(d=>d.required>d.limit&&(d.unit!=="cells"||
  d.required===(d.nodes*(d.widths[0]+d.widths[1])+d.actionSlots)*d.visits));
export type PolicyLimitDetail=z.infer<typeof policyLimitDetail>;
export function matchesPolicyLimit(error:string|null,detail:PolicyLimitDetail) {
  if(detail.unit==="nodes")return error==="VALUE_LIMIT_ATTRIBUTION_NODES";
  if(detail.unit==="cells")
    return error===(detail.stage==="flop-total"||detail.stage==="attribution"?"VALUE_LIMIT_TOTAL_CELLS":"VALUE_LIMIT_GROUP_CELLS");
  return error==="VALUE_LIMIT_WORKSPACE"||error==="VALUE_LIMIT_HOST"||
    error==="VALUE_LIMIT_FRONTIER"&&detail.stage==="frontier"||
    error==="VALUE_LIMIT_RESULT"&&detail.stage==="result";
}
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
  limitDetail:policyLimitDetail.optional(),
  readiness:policyMetricReadiness,
}).strict().superRefine((s,ctx)=>{
  const deferred=Object.values(s.readiness).every(v=>v==="deferred");
  if((s.status==="idle"&&(s.jobId!==null||s.evaluatorSha256!==null||s.bankProgress.total!==0||s.error!==null))||
     (s.status!=="idle"&&(s.jobId===null||s.evaluatorSha256===null))||
     (s.limitDetail&&(s.limitDetail.stage==="attribution"||s.status!=="resource-limit"||!matchesPolicyLimit(s.error,s.limitDetail)))||
     (s.status!=="complete"&&!deferred))
    ctx.addIssue({code:z.ZodIssueCode.custom,message:"Inconsistent root evaluation readiness"});
});
export type RootState=z.infer<typeof policyRootState>;
