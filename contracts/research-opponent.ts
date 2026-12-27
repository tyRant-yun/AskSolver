import {z} from "zod";
import {studyCombo, studyDigest} from "./solver/offline-study.ts";

export const modelVersion="asksolver.opponent-model/1" as const;
export const experimentVersion="asksolver.experiment-plan/1" as const;
export const preset=z.enum([
  "underbluff","overbluff","overfold","overcall","underraise","overraise","passive","overaggressive",
  "calling-station","fit-or-fold","fast-play","slow-play","missed-draw-give-up","thin-value-deficit",
  "polarization-error","sizing-tell","protection-bias","river-honesty","delayed-aggression","custom",
]);
export const role=z.enum([
  "all","nuts","strong-value","thin-value","showdown-value","bluff-catcher","weak","unimproved",
  "nut-draw","weak-draw","missed-draw","missed-flush","missed-straight","missed-bluff","missed-flush-bluff","missed-straight-bluff","bluff","pure-bluff","semi-bluff",
  "blocker-bluff","no-key-blocker","unblocker","protection","uncertain",
]);
export const physicalPath=z.array(z.union([
  z.number().int().min(0).max(255),z.string().regex(/^[2-9TJQKA][cdhs]$/),
])).max(24);
const amount=z.string().regex(/^(?:raise|bet)-to:[1-9][0-9]{0,9}$/);
export const physicalAction=z.union([z.enum(["check","fold","call"]),amount]);
export const semanticAction=z.union([physicalAction,z.enum(["bet","raise","aggressive","largest","smallest"])]);
const fraction=z.number().min(0).max(1);
const hand=studyCombo.refine(c=>c.slice(0,2)!==c.slice(2));
export const deviationRule=z.strictObject({
  id:z.string().regex(/^[A-Za-z0-9_-]{1,32}$/).refine(x=>x!=="__proto__"&&x!=="manual"),
  preset,
  street:z.enum(["any","flop","turn","river"]),
  path:physicalPath.optional(),
  line:z.enum(["any","checked-to","check-raise","delayed"]).optional(),
  action:semanticAction,
  minPot:z.number().min(0).max(1e9).optional(),
  maxPot:z.number().min(0).max(1e9).optional(),
  filter:role,
  hands:z.array(hand).min(1).max(1326).optional(),
  method:z.enum(["frequency","mass","share","points","swap"]),
  change:z.number().min(-1).max(4),
  redistribute:z.union([semanticAction,z.enum(["passive","proportional"])]),
}).superRefine((r,ctx)=>{
  if((r.minPot??0)>(r.maxPot??1e9))ctx.addIssue({code:"custom",path:["maxPot"],message:"下注比例上下界颠倒"});
  if(r.method==="share"&&r.change<0||["share","points"].includes(r.method)&&r.change>1)
    ctx.addIssue({code:"custom",path:["change"],message:"构成占比使用 0–1，频率加数使用 −1 到 1"});
  if(r.hands&&new Set(r.hands).size!==r.hands.length)
    ctx.addIssue({code:"custom",path:["hands"],message:"实体组合重复"});
});
export const manualOverride=z.strictObject({
  path:physicalPath,
  actions:z.array(physicalAction).min(2).max(256),
  rows:z.record(hand,z.array(fraction).min(2).max(256)),
}).refine(r=>new Set(r.actions).size===r.actions.length&&Object.keys(r.rows).length>0&&
  Object.values(r.rows).every(row=>row.length===r.actions.length&&Math.abs(row.reduce((a,b)=>a+b,0)-1)<1e-10),
  "人工覆写需要完整按序的动作频率，每手合计为 1");
export const opponentModel=z.strictObject({
  version:z.literal(modelVersion), name:z.string().min(1).max(80).refine(x=>x.trim().length>0),
  seat:z.union([z.literal(0),z.literal(1)]),
  conflict:z.enum(["reject","compose"]),
  rules:z.array(deviationRule).max(64), overrides:z.array(manualOverride).max(64),
}).superRefine((m,ctx)=>{
  const n=m.rules.length+m.overrides.length;
  if(n<1||n>64)ctx.addIssue({code:"custom",path:["rules"],message:"请设置 1 到 64 条规则或逐手覆写"});
  if(new Set(m.rules.map(r=>r.id)).size!==m.rules.length)
    ctx.addIssue({code:"custom",path:["rules"],message:"规则标识重复"});
  if(new Set(m.overrides.map(r=>JSON.stringify(r.path))).size!==m.overrides.length)
    ctx.addIssue({code:"custom",path:["overrides"],message:"请合并同一节点的人工覆写"});
});
const offset=z.number().int().nonnegative().safe();
export const opponentRule=z.strictObject({
  version:z.literal(experimentVersion), kind:z.literal("opponent"),
  policySha256:studyDigest, targetPctPot:z.number().min(1e-9).max(100), model:opponentModel,
  scenarios:z.array(z.strictObject({scale:fraction,weight:z.number().min(1e-9).max(1e6)})).min(1).max(25)
    .refine(a=>a.every((x,i)=>!i||a[i-1].scale<x.scale),"强度必须严格递增"),
  observe:physicalPath.nullable(),
  inspect:z.strictObject({index:offset,offset,siteOffset:offset.optional(),heroOffset:offset.optional(),switchOffset:offset.optional()}),
}).refine(r=>r.inspect.index<r.scenarios.length,"当前页没有对应情景");

export const experimentPlan=z.strictObject({
  studyId:studyDigest, root:physicalPath, path:physicalPath,
  mode:z.enum(["response","equilibrium"]),rounds:z.number().int().min(1).max(4096),
  rule:opponentRule,
}).superRefine((p,ctx)=>{
  if(p.mode==="response"&&p.rounds!==1)
    ctx.addIssue({code:"custom",path:["rounds"],message:"固定对手的最佳回应只计算一遍"});
  const {model,observe}=p.rule;
  const paths=[p.path,observe,...model.rules.map(r=>r.path),...model.overrides.map(r=>r.path)];
  if(paths.some(k=>k&&p.root.some((x,i)=>k[i]!==x)))
    ctx.addIssue({code:"custom",path:["root"],message:"观察根必须覆盖模型的所有锁定点和观察点"});
});
export type OpponentModel=z.infer<typeof opponentModel>;
export type ExperimentPlan=z.infer<typeof experimentPlan>;
export type DeviationRule=z.infer<typeof deviationRule>;
export type OpponentPreset=z.infer<typeof preset>;
export type HandRole=z.infer<typeof role>;
