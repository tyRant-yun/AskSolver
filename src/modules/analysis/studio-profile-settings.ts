import { z } from "zod";
import { generatorSchema } from "./studio-generator.ts";
import { decisionLocksSchema } from "./studio-decision-locks.ts";
import { handClasses } from "../study/domain.ts";
import type { ProfileContext, ProfileShape, ReactionShape } from "./range-studio-profile.ts";
import { heuristicCurves, splitScoredMass, validateModelContext, type HandCurve, type RangeModelContext } from "./range-studio-calibration.ts";

const labels = new Set(handClasses.map(h => h.label));
const handKey = z.string().refine(k => labels.has(k));
const score = z.number().min(-200).max(200);
const curveSchema = z.strictObject({score, width:z.number().min(.05).max(20)});
const activationSchema = z.strictObject({onset:z.number().min(0).max(200),width:z.number().min(.05).max(200)});
const frontByHand = z.record(
  z.string().refine(key => ["AA", "KK", "QQ", "AKs", "AKo"].includes(key)),
  z.number().min(0).max(100),
);
const prefsSchema = z.strictObject({
  frontByHand:frontByHand.optional(),
  frontPct:z.number().min(0).max(100).optional(),
  generator:generatorSchema.optional(),
  overrides:z.record(handKey,activationSchema).optional(),
  reactionOverrides:z.record(handKey,curveSchema).optional(),
  premiumSlowplay:z.number().min(0).max(100).optional(),
  individualSlowplay:z.record(handKey,z.number().min(0).max(100)).optional(),
});
const targetSchema=z.strictObject({
  backCombos:z.number().min(0).max(1326).optional(),
  frontByHand:frontByHand.optional(),
  frontPct:z.number().min(0).max(100).optional(),
  shape:z.enum(["linear","polar","condensed"]),
  basis:z.enum(["parent","deck"]),
  percent:z.number().min(0).max(100),
  overrides:z.record(handKey,activationSchema).optional(),
});
const savedTargetsSchema=z.strictObject({
  legacyCurves:z.literal(true).optional(),
  scenario:z.string().min(1).max(180),
  call:targetSchema.optional(),
  raise:targetSchema.optional(),
  preferences:prefsSchema.optional(),
  locks:decisionLocksSchema.optional(),
});
export type SavedTargets=z.infer<typeof savedTargetsSchema>;
export const automaticSchema=z.strictObject({
  call:savedTargetsSchema.optional(),
  defend:savedTargetsSchema.optional(),
});
export const studioProfilesSchema = z.record(z.string().min(1).max(160),prefsSchema).refine(x=>Object.keys(x).length<=64);
export type StudioProfiles = z.infer<typeof studioProfilesSchema>;
export type StudioProfilePreferences = z.infer<typeof prefsSchema>;
export type ReactionOverrides = Record<string,{score:number;width:number}>;
type Mode = ProfileShape | `reaction:${ReactionShape}`;

function toBb(raw:string) {
  if(!/^\d+(?:\.\d{1,2})?$/.test(raw)) throw Error("profile-scenario-amount");
  return Number(raw);
}
/** Use actual raises-to and the same seat order as the action line; no
 * defaults hidden inside a profile or identity. */
export function studioModelContext(context:ProfileContext, reaction=false):RangeModelContext {
  const {pair,sizes,slot} = context;
  const [opener,responder] = pair ?? ["SB","BB"];
  const stackBb=toBb(sizes.stack),openToBb=toBb(sizes.open);
  const stage=slot==="open"?"open":slot==="call"||slot==="three"?"facing-open":"facing-three-bet";
  const result:RangeModelContext={table:context.table ?? (pair?"6max":"hu"),opener,responder,stage,stackBb,openToBb,rakeModel:"none",anteBb:0};
  if(stage==="facing-three-bet") result.threeBetToBb=toBb(sizes.three);
  if(slot==="three"||reaction&&stage==="facing-open") result.offeredRaiseToBb=toBb(sizes.three);
  if(slot==="four"||reaction&&stage==="facing-three-bet"||slot==="last") result.offeredRaiseToBb=toBb(sizes.four);
  return validateModelContext(result);
}
export function profilePreferenceKey(context:ProfileContext,mode:Mode) {
  const r=mode.startsWith("reaction:");
  const c=studioModelContext(context,r);
  const action=r?c.stage:context.slot;
  return JSON.stringify([c.table,c.opener,c.responder,action,c.stackBb,c.openToBb,c.threeBetToBb??null,c.offeredRaiseToBb??null,mode]);
}
export function profilePreferences(profiles:StudioProfiles|undefined, context:ProfileContext,mode:Mode):StudioProfilePreferences {
  try{return profiles?.[profilePreferenceKey(context,mode)]??{};}catch{return {};}
}
export function updateProfilePreferences(profiles:StudioProfiles|undefined,context:ProfileContext,mode:Mode,prefs:StudioProfilePreferences):StudioProfiles {
  const key=profilePreferenceKey(context,mode);
  const checked=prefsSchema.parse(prefs);
  // The bounded history is keyed by explicit scenario, not source weights.
  const out={...profiles};
  delete out[key];
  if(Object.values(checked).some(x=>typeof x==="number"||x&&Object.keys(x).length)) out[key]=checked;
  return studioProfilesSchema.parse(Object.fromEntries(Object.entries(out).slice(-64)));
}
export function studioReactionCurves(context:ProfileContext,shape:ReactionShape,overrides?:ReactionOverrides):Record<string,HandCurve> {
  const curves=heuristicCurves(studioModelContext(context,true),shape,"reaction",context.legacyCurves);
  return {...curves,...overrides};
}
export function allocateStudioReaction(input:{
  source:import("../study/domain.ts").RangeWeights; context:ProfileContext;shape:ReactionShape;basis:"source"|"deck";percent:number;
  premiumSlowplayPct:number;reactionOverrides?:ReactionOverrides;individualSlowplay?:Record<string,number>
}) {
  return splitScoredMass({legacyCurves:input.context.legacyCurves,source:input.source,curves:studioReactionCurves(input.context,input.shape),percent:input.percent,basis:input.basis,slowplayPct:input.premiumSlowplayPct,individualSlowplay:input.individualSlowplay,overrides:input.reactionOverrides});
}
