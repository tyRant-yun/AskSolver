import { classifyCombo } from "../../src/modules/analysis/hand-classification.ts";
import {
  rangeAnalyzeResult,
  rangeContrastResult,
  type RangeAnalyzeResult,
  type RangeContrastResult,
} from "../../contracts/research-matrix.ts";
import {
  harnessVersion,
  type MetricNumber,
} from "../../contracts/research-harness.ts";
import { labelEvidence } from "./agent-line.ts";
import {actionResponseResult,type ActionResponseResult} from "../../contracts/research-action-response.ts";
import { retainedCardFacts } from "./card-facts.ts";

export const defaultEvidenceBytes = 48_000;
export type EvidenceProjection = {
  data: unknown;
  originalBytes: number;
  projectedBytes: number;
  // True means every public response field survives in the model projection,
  // NOT that the solver covered every legal row or materialized every value.
  complete: boolean;
};
type Options = { maxBytes?: number; compactActionResponse?: boolean; sampleCards?: boolean };
type Group = RangeAnalyzeResult["groups"][number];
const bytes = (value: unknown) =>
  Buffer.byteLength(JSON.stringify(value) ?? "null", "utf8");
const asRecord = (v: unknown): Record<string, unknown> | undefined =>
  v !== null && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : undefined;
function cap(opts: Options) {
  const n = opts.maxBytes ?? defaultEvidenceBytes;
  if (!Number.isSafeInteger(n) || n < 64 || n > defaultEvidenceBytes)
    throw Error("invalid evidence byte cap");
  return n;
}
function metric(v: MetricNumber) {
  // A ready zero remains numeric zero; missing/error states never become a
  // number. The error reason survives the columnar wire view.
  return v.state === "error" ? [v.state, null, v.code] : [v.state, v.value];
}
function group(
  g: Group,
  samples: boolean,
  actions: boolean,
  frequencyIndex: (v: number[] | null) => number | null,
) {
  return {
    id: g.id,
    filter: g.filter,
    coverage: g.coverage,
    share: metric(g.share),
    evBb: metric(g.evBb),
    equity: metric(g.equity),
    ...(actions
      ? {
          actionRows: g.actions.map((a) => [
            metric(a.conditionalFrequency),
            metric(a.observedRangeContribution),
            metric(a.fixedActionEvBb),
            metric(a.selectionConditionedEvBb),
            a.selectedJointMass,
          ]),
        }
      : {}),
    ...(samples
      ? {
          sampleRows: g.samples.map((s) => [
            s.combo,
            s.availability,
            s.jointMass,
            metric(s.equity),
            metric(s.evBb),
            frequencyIndex(s.frequencies),
          ]),
        }
      : {}),
  };
}
// Nominal completions are properties of individual hands, never of a whole
// filter. Add only samples already exposed to the provider, within its byte cap.
function sampleCardFacts(src: RangeAnalyzeResult | RangeContrastResult) {
  const board = src.proof.identity.board;
  const groups = "groups" in src ? src.groups : [src.left, src.right];
  const cards = new Map<string, unknown>();
  for (const group of groups) {
    for (const { combo, availability, jointMass } of group.samples) {
      if (cards.size >= 12) break;
      if (availability !== "available" || !jointMass || cards.has(combo))
        continue;
      const hand = classifyCombo(combo, board, true);
      if (!hand) continue;
      const ranks = new Set(
        [...board, combo.slice(0, 2), combo.slice(2)].map((c) => c[0]),
      );
      cards.set(combo, {
        made: hand.made,
        ...(hand.made === "高牌"
          ? { high: [..."AKQJT98765432"].find((r) => ranks.has(r)) }
          : {}),
        straightDraw: hand.straightDraw?.kind ?? null,
        completingRanks:
          hand.straightDraw?.completions.map((c) => c.rank) ?? [],
      });
    }
  }
  return Object.fromEntries(cards);
}

function matrixProjection(
  src: RangeAnalyzeResult | RangeContrastResult,
  samples: boolean,
  actions: boolean,
) {
  const groups = "groups" in src ? src.groups : [src.left, src.right];
  const sampleFrequencyVectors: number[][] = [];
  const frequencyIndices = new Map<string, number>();
  const frequencyIndex = (v: number[] | null): number | null => {
    if (v === null) return null;
    const same = JSON.stringify(v);
    const existing = frequencyIndices.get(same);
    if (existing !== undefined) return existing;
    const index = sampleFrequencyVectors.length;
    sampleFrequencyVectors.push(v);
    frequencyIndices.set(same, index);
    return index;
  };
  const actionOrder =
    src.proof.identity.actor === src.proof.identity.seat
      ? src.proof.identity.actions
      : [];
  const base = {
    version: src.version,
    proof: src.proof,
    rootRelativeReach: src.rootRelativeReach,
    sourceLineReach: src.sourceLineReach,
    // A compact model-facing representation only: the canonical tool result
    // and its source proof remain untouched outside this projection.
    modelProjection: {
      format: "range-evidence-columns/1",
      complete: samples && actions,
      metricTuple: ["state", "value", "errorCodeIfError"],
      actionOrder,
      sampleColumns: [
        "combo",
        "availability",
        "jointMass",
        "equity",
        "evBb",
        "frequencyVectorIndex",
      ],
      ...(samples
        ? {
            sampleFrequencyVectors,
            frequencyVectorMeaning:
              "zero-based table index; null means no strategy",
          }
        : {}),
      actionColumns: [
        "conditionalFrequency",
        "observedRangeContribution",
        "fixedActionEvBb",
        "selectionConditionedEvBb",
        "selectedJointMass",
      ],
      ...(samples
        ? {}
        : { omittedSamples: groups.reduce((n, g) => n + g.samples.length, 0) }),
      ...(actions ? {} : { actionRowsOmitted: true }),
    },
  };
  if ("groups" in src)
    return {
      ...base,
      groups: src.groups.map((g) => group(g, samples, actions, frequencyIndex)),
    };
  return {
    ...base,
    relation: src.relation,
    left: group(src.left, samples, actions, frequencyIndex),
    right: group(src.right, samples, actions, frequencyIndex),
    match: src.match,
    matchedWeight: src.matchedWeight,
    matchedPairs: src.matchedPairs,
    unmatchedLeft: src.unmatchedLeft,
    unmatchedRight: src.unmatchedRight,
    matchedLeftJointMass: src.matchedLeftJointMass,
    matchedRightJointMass: src.matchedRightJointMass,
    ...(actions
      ? {
          matchedActions: src.matchedActions.map((a) => ({
            action: a.action,
            leftFrequency: metric(a.leftFrequency),
            rightFrequency: metric(a.rightFrequency),
            delta: metric(a.delta),
          })),
        }
      : { matchedActionsOmitted: true }),
  };
}
function matrixCoverageProjection(
  src: RangeAnalyzeResult | RangeContrastResult,
) {
  const coverage = (g: Group) => ({
    id: g.id,
    filter: g.filter,
    coverage: g.coverage,
  });
  return {
    version: src.version,
    proof: src.proof,
    rootRelativeReach: src.rootRelativeReach,
    sourceLineReach: src.sourceLineReach,
    modelProjection: {
      format: "range-evidence-coverage-only/1",
      complete: false,
      groupMetricsOmitted: true,
      actionRowsOmitted: true,
      omittedSamples: ("groups" in src
        ? src.groups
        : [src.left, src.right]
      ).reduce((n, g) => n + g.samples.length, 0),
    },
    ...("groups" in src
      ? { groups: src.groups.map(coverage) }
      : {
          relation: src.relation,
          left: coverage(src.left),
          right: coverage(src.right),
          match: src.match,
          matchedWeight: src.matchedWeight,
          matchedPairs: src.matchedPairs,
          unmatchedLeft: src.unmatchedLeft,
          unmatchedRight: src.unmatchedRight,
          matchedLeftJointMass: src.matchedLeftJointMass,
          matchedRightJointMass: src.matchedRightJointMass,
          matchedActionsOmitted: true,
        }),
  };
}
/** Exact, reversible model-facing action-response encoding. Keep all
 * identities, denominators, nulls, observed-mass/coverage and limitations. */
export function actionResponseColumns(src:ActionResponseResult){
  const encode=(d:ActionResponseResult["parentConditional"])=>d.actions.map(a=>[a.mass,a.shareOfExpectedCompatibleMass,...a.made.flatMap(m=>[m.mass,m.shareWithinAction])]);
  const without=(d:ActionResponseResult["parentConditional"])=>{const {actions,...totals}=d;return totals;};
  const {parentConditional,actualSelectedBet,...identity}=src;
  return {...identity,parentConditional:without(parentConditional),actualSelectedBet:without(actualSelectedBet),modelProjection:{format:"action-response-columns/1",complete:true,actionOrder:src.child.actions,kinds:parentConditional.actions.map(a=>a.kind),columns:["mass","shareOfExpectedCompatibleMass","worseMass","worseShareWithinAction","tieMass","tieShareWithinAction","betterMass","betterShareWithinAction"],parentRows:encode(parentConditional),actualRows:encode(actualSelectedBet)}};
}
function actionResponseCoverage(src:ActionResponseResult){
  const {parentConditional,actualSelectedBet,...identity}=src;
  const totals=(d:ActionResponseResult["parentConditional"])=>{const {actions,...rest}=d;return rest;};
  return {...identity,parentConditional:totals(parentConditional),actualSelectedBet:totals(actualSelectedBet),modelProjection:{format:"action-response-coverage-only/1",complete:false,actionRowsOmitted:true},truncated:true};
}
function pick(
  source: Record<string, unknown> | undefined,
  keys: readonly string[],
) {
  if (!source) return {};
  return Object.fromEntries(
    keys.filter((k) => Object.hasOwn(source, k)).map((k) => [k, source[k]]),
  );
}
function legacyIdentity(value: unknown) {
  const row = asRecord(value);
  if (!row) return;
  const source = asRecord(row.source);
  return {
    ...pick(row, [
      "studyId",
      "gameId",
      "contextId",
      "path",
      "seat",
      "board",
      "rootBoard",
      "kind",
      "actor",
      "actions",
      "scope",
      "units",
      "weighting",
      "reachBasis",
      "absoluteReach",
      "sourceLineReach",
      "valueStatus",
      "evaluation",
      "valueMethod",
      "evidence",
      "harnessIdentity",
      "sourceQuality",
    ]),
    ...(source
      ? {
          source: pick(source, [
            "manifestSha256",
            "referenceStudyId",
            "referenceRoot",
            "absoluteReach",
            "sourceCommit",
            "scoreSource",
            "targetMet",
            "solverTargetMet",
            "targetCbb",
            "strategyEncoding",
          ]),
        }
      : {}),
  };
}
const omitted = { truncated: true, projection: "omitted", reason: "budget" };
function wrap(data: unknown, wrapped: boolean) {
  return wrapped ? { ok: true, data } : data;
}
/** Bounded *public tool evidence* projection. Never pass private model
 * continuation/system prompts to this function. No serialized JSON prefixes.
 */
export function projectPublicEvidence(
  raw: unknown,
  opts: Options = {},
): EvidenceProjection {
  const max = cap(opts);
  const w = asRecord(raw),
    wrapped = w?.ok === true;
  const candidate = wrapped ? w.data : raw;
  const analyze = rangeAnalyzeResult.safeParse(candidate);
  const contrast = rangeContrastResult.safeParse(candidate);

  const original = labelEvidence(raw ?? null);
  const originalBytes = bytes(original);
  const valid = (
    data: unknown,
    complete: boolean,
  ): EvidenceProjection | undefined => {
    const projectedBytes = bytes(data);
    return projectedBytes <= max
      ? { data, originalBytes, projectedBytes, complete }
      : undefined;
  };
  const typed = asRecord(candidate);
  if (
    typed?.version === harnessVersion &&
    ("groups" in typed || "relation" in typed) &&
    !analyze.success &&
    !contrast.success
  )
    return valid(
      { truncated: true, projection: "omitted", reason: "invalid-shape" },
      false,
    )!;
  if(typed?.method==="fixed-archived-child-response/1"){
    const response=actionResponseResult.safeParse(candidate);
    if(!response.success)return valid({truncated:true,projection:"omitted",reason:"invalid-shape"},false)!;
    const compact=wrap(actionResponseColumns(response.data),wrapped);
    if(opts.compactActionResponse&&bytes(compact)<originalBytes){const exact=valid(compact,true);if(exact)return exact;}
    const full=valid(original,true);if(full)return full;
    // Too large even after lossless column encoding. Never present an
    // incomplete per-action subset as complete; retain explicit totals only.
    const exact=valid(compact,true);if(exact)return exact;
    return valid(wrap(actionResponseCoverage(response.data),wrapped),false)??valid(omitted,false)!;
  }
  if (analyze.success || contrast.success) {
    const src = analyze.success ? analyze.data : contrast.data!;
    // Do the column encoding even for small inputs when it is advantageous.
    const columns = matrixProjection(src, true, true);
    const compact = wrap(columns, wrapped);
    if (opts.sampleCards) {
      const sampleCards = sampleCardFacts(src);
      if (Object.keys(sampleCards).length) {
        const base = bytes(compact) < originalBytes ? columns : src;
        const enriched = valid(wrap({ ...base, sampleCards }, wrapped), true);
        if (enriched) return enriched;
      }
    }
    if (bytes(compact) < originalBytes) {
      const exact = valid(compact, true);
      if (exact) return exact;
    }
    const full = valid(original, true);
    if (full) return full;
    for (const actionRows of [true, false]) {
      const partial = wrap(matrixProjection(src, false, actionRows), wrapped);
      const projected = valid(partial, false);
      if (projected) return projected;
    }
    const coverage = valid(wrap(matrixCoverageProjection(src), wrapped), false);
    if (coverage) return coverage;
    // If even identity+coverages don't fit, don't return a misleading subset.
    return valid(omitted, false)!;
  }
  const full = valid(original, true);
  if (full) return full;
  // Legacy tool replies retain established whole card/metric/ledger facts and
  // physical identities; omit entire sections rather than a misleading prefix.
  const obj = asRecord(wrapped ? w.data : raw);
  const retained = retainedCardFacts(original);
  const identity = legacyIdentity(obj?.node ?? obj);
  const comparison =
    obj?.before && obj?.after
      ? {
          before: legacyIdentity(obj.before),
          after: legacyIdentity(obj.after),
          ...pick(obj, ["relation", "weighting", "delta"]),
        }
      : undefined;
  const summary = {
    truncated: true,
    projection: "incomplete",
    omittedSections: true,
    ...(identity && Object.keys(identity).length ? { identity } : {}),
    ...(comparison ? { comparison } : {}),
    ...retained,
  };
  const projected = valid(summary, false);
  if (projected) return projected;
  const minimal = valid(
    {
      truncated: true,
      projection: "incomplete",
      omittedSections: true,
      ...(identity ? { identity } : {}),
      ...(comparison
        ? { comparison: { before: comparison.before, after: comparison.after } }
        : {}),
    },
    false,
  );
  return minimal ?? valid(omitted, false)!;
}

export function boundedPublicEvidence(raw: unknown, opts: Options = {}) {
  return projectPublicEvidence(raw, opts).data;
}

const defaultContextLimits = {
  maxProviderInputBytes: 512 * 1024,
  maxTurnProviderInputBytes: 2 * 1024 * 1024,
};
export type ContextByteMetrics = {
  projectedResponses: number;
  incompleteProjections: number;
  originalEvidenceBytes: number;
  projectedEvidenceBytes: number;
  providerInputBytes: number;
  maxProviderInputBytesSeen: number;
  providerRequestCount: number;
  providerInputDenied: number;
  requestedCompletionTokens: number;
};
/** Separate actual serialized input byte admission from provider output-token
 * reservations. Never truncate/rewrite private continuation history.
 * No text or provider request object is stored.
 */
export function contextProjectionBudget(
  options: Partial<typeof defaultContextLimits> = {},
) {
  const limits = { ...defaultContextLimits, ...options };
  for (const [key, n] of Object.entries(limits))
    if (
      !Number.isSafeInteger(n) ||
      n <= 0 ||
      n > defaultContextLimits[key as keyof typeof defaultContextLimits]
    )
      throw Error("invalid context byte budget");
  const s: ContextByteMetrics = {
    projectedResponses: 0,
    incompleteProjections: 0,
    originalEvidenceBytes: 0,
    projectedEvidenceBytes: 0,
    providerInputBytes: 0,
    maxProviderInputBytesSeen: 0,
    providerRequestCount: 0,
    providerInputDenied: 0,
    requestedCompletionTokens: 0,
  };
  return {
    project(raw: unknown, opts: Options = {}) {
      const p = projectPublicEvidence(raw, opts);
      s.projectedResponses++;
      s.originalEvidenceBytes += p.originalBytes;
      s.projectedEvidenceBytes += p.projectedBytes;
      if (!p.complete) s.incompleteProjections++;
      return p;
    },
    // Call only when the request would actually be sent. If denied, no model
    // request should be admitted, and the caller retains public evidence.
    admitProviderInput(inputBytes: number, completionTokens: number, reserveInputBytes = 0) {
      if (
        !Number.isSafeInteger(inputBytes) ||
        inputBytes < 0 ||
        !Number.isSafeInteger(completionTokens) ||
        completionTokens < 0 ||
        !Number.isSafeInteger(reserveInputBytes) || reserveInputBytes < 0 ||
        reserveInputBytes > limits.maxTurnProviderInputBytes
      )
        throw Error("invalid request accounting");
      if (
        inputBytes > limits.maxProviderInputBytes ||
        s.providerInputBytes + inputBytes + reserveInputBytes > limits.maxTurnProviderInputBytes
      ) {
        s.providerInputDenied++;
        return false;
      }
      s.providerRequestCount++;
      s.providerInputBytes += inputBytes;
      s.maxProviderInputBytesSeen = Math.max(
        s.maxProviderInputBytesSeen,
        inputBytes,
      );
      s.requestedCompletionTokens += completionTokens;
      return true;
    },
    snapshot: () => ({ ...s }),
  };
}
