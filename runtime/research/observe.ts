import type { OfflineStudies } from "../analysis/offline-study.ts";
import type { compactTrial } from "../engines/compact-trial.ts";
import {
  lockReference, managedLockReference,
  type StudyNode,
} from "../../contracts/solver/offline-study.ts";
import { harnessNodeIdentity, harnessVersion } from "../../contracts/research-harness.ts";
import { hash } from "../store.ts";
import { describeDomainModel } from "./domain-assumptions.ts";
import { nodeMetricsEvidence } from "./metric-facts.ts";

type Path = StudyNode["path"];
export type Cpu = ReturnType<typeof compactTrial>;
export function problem(code: string, message: string) {
  return Object.assign(new Error(message), { code });
}
export function observations(studies: OfflineStudies, cpu?: Cpu,
  policyReports?: (id: string) => Promise<{chance:boolean;contributions:boolean;evBreakdown:boolean}>) {
  async function list(offset = 0, limit = 25) {
    const offline = await studies.catalog();
    const entries = new Map<
      string,
      {
        studyId: string;
        title: string;
        board: string[];
        gameId: string;
        managed: boolean;
        nodes?: number;
        storage?: string;
        referenceStudyId?: string;
        lockReference: ReturnType<typeof lockReference> | null;
      }
    >(
      offline.entries.map((e) => [
        e.key.slice(6),
        {
          studyId: e.key.slice(6),
          title: e.label,
          board: e.board,
          gameId: e.gameId,
          managed: false,
          lockReference: null,
        },
      ]),
    );
    for (const e of cpu?.catalog.list().entries ?? []) {
      if (e.trash || !e.available || (e.receipt.analysisProfile==="fixed-policy-lazy/1"&&!cpu?.host.policyHost)) continue;
      const r = e.receipt;
      entries.set(r.manifestSha256, {
        studyId: r.manifestSha256,
        title: e.title,
        board: r.board,
        gameId: r.gameId,
        managed: true,
        nodes: r.nodes,
        storage: r.analysisProfile === "fixed-policy-lazy/1"
          ? r.sourceKind === "locked-river-window/1" || r.layout === "policy-explicit-river-window/1"
            ? "policy-explicit-river-window/1" : "policy-lossless-1"
          : r.mode,
        referenceStudyId:
          typeof r.referenceStudyId === "string" &&
          /^[a-f0-9]{64}$/.test(r.referenceStudyId)
            ? r.referenceStudyId
            : undefined,
        // Legacy receipts have no encoding. Never infer it just from storage mode.
        lockReference:
          r.analysisProfile==="fixed-policy-lazy/1" ? null : typeof r.strategyEncoding === "string"
            ? lockReference(
                {
                  scope: "complete-tree",
                  strategyEncoding: r.strategyEncoding,
                },
                !!cpu?.lockSource,
              )
            : r.mode === "s1"
              ? lockReference({ scope: "complete-subtree" }, !!cpu?.lockSource)
              : null,
      });
    }
    return {
      entries: [...entries.values()].slice(offset, offset + limit),
      total: entries.size,
    };
  }
  async function mount(studyId:string) {
    const entry = cpu?.find(studyId);
    if (cpu && entry) await studies.trial(entry, cpu.host);
    else if (!(await studies.hasArchive("study-" + studyId)))
      throw problem("STUDY_NOT_FOUND", "研究不存在或已移至回收站");
    return entry;
  }
  async function inspect(studyId: string, path: Path, seat?: 0 | 1, includeLedger=false, includeValues=false, valueSignal?:AbortSignal,identitySeat?:0|1) {
    valueSignal?.throwIfAborted();
    const entry = await mount(studyId);
    valueSignal?.throwIfAborted();
    const { node, meta, report, rootPotBb,ledger,valueStatus,evaluation } = await studies.research(studyId, path, seat, includeLedger, includeValues, valueSignal);
    const quality = cpu?.catalog.assessment(studyId);
    const assessment = quality ? {...quality, targetCbb: quality.targetCbb ?? meta.provenance.targetCbb ?? null} : null;
    // Authenticated reader metadata, never inferred from a visible board alone.
    const evidenceSeat=seat??identitySeat??(node.kind==="decision"?node.actor:undefined);
    const lazy=valueStatus==="deferred"||valueStatus==="ready";
    const identity=evidenceSeat==null?undefined:harnessNodeIdentity.safeParse({
      version:harnessVersion,studyId,path:node.path,seat:evidenceSeat,gameId:node.gameId,contextId:meta.contextId,
      archiveKind:lazy?(meta.sourceKind==="locked-river-window/1"?"policy-explicit-river-window/1":"policy-lossless-1"):"legacy-valued",rootBoard:meta.game?.board,board:node.board,
      kind:node.kind,actor:node.actor,actions:node.actions,scope:meta.scope,
      encoding:managedLockReference(meta,!!entry,node.board,!!cpu?.policyLockSource,!!cpu?.lockSource).encoding,
      valueAvailability:valueStatus==="ready"?"fixed-policy-ready":valueStatus==="deferred"?"deferred":valueStatus==="stored-deferred"?"stored-deferred":"archived-ready",
      evaluatorSha256:valueStatus==="ready"?evaluation?.evaluatorSha256:null,
    });
    const observation = {
      ...node,
      studyId,
      ...(lazy?{
        policyLayout:meta.sourceKind==="locked-river-window/1"?"policy-explicit-river-window/1":"policy-lossless-1",
        reportCapabilities:await policyReports?.(studyId),
      }:{}),
      contextId:meta.contextId,
      ...("qualityBasis" in meta&&meta.qualityBasis==="gpu-checkpoint-not-evaluated"?{harnessSourceQuality:"not-evaluated" as const}:{}),
      ...(identity?.success?{harnessIdentity:identity.data}:{}),
      scope: meta.scope,
      mode: meta.mode,
      units: meta.units,
      assumptions: describeDomainModel(meta, quality),
      weighting: "compatible-joint-reach",
      reachBasis: "study-root",
      sourceLineReach:
        meta.provenance.absoluteReach == null
          ? null
          : meta.provenance.absoluteReach * node.absoluteReach,
      lockReference: managedLockReference(meta,!!entry,node.board,!!cpu?.policyLockSource,!!cpu?.lockSource),
      ...(valueStatus?{valueStatus,evaluation,valueMethod:lazy?"fixed-policy-only-not-re-solved":"archived-values-not-read"}:{}),
      assessment,
      metricFacts: nodeMetricsEvidence(node, meta, assessment, rootPotBb),
      ...(ledger?{ledgerFacts:ledger}:{}),
      quality: meta.nodeLock ?? meta.quality?.solution ?? null,
      source: meta.provenance,
      evidence: { studyId, path, seat },
    };
    return { observation, report };
  }
  async function compare(
    studyId: string,
    path: Path,
    otherStudyId: string,
    otherPath: Path,
    requireRelation?: "direct-derivation",
    includeValues=true,
    signal?: AbortSignal,
  ) {
    const { observation: before } = await inspect(studyId,path,undefined,false,includeValues,signal);
    const { observation: after } = await inspect(otherStudyId,otherPath,undefined,false,includeValues,signal);
    const ref = after.source;
    const linked =
      studyId !== otherStudyId &&
      ref.referenceStudyId === studyId &&
      (ref.referenceGameId===undefined||ref.referenceGameId===before.gameId)&&
      (ref.referenceContextId===undefined||ref.referenceContextId===before.contextId)&&
      ref.referenceRoot &&
      hash([...ref.referenceRoot, ...otherPath]) === hash(path);
    const shape = (n: StudyNode) =>
      hash([n.board, n.kind, n.actor, n.potBb, n.actions]);
    if (
      (requireRelation === "direct-derivation" && !linked) ||
      (!linked &&
        (before.gameId !== after.gameId || hash(path) !== hash(otherPath))) ||
      shape(before) !== shape(after) ||
      hash(before.units) !== hash(after.units)
    )
      throw problem(
        "INCOMPARABLE",
        "需要同一博弈、行动线和菜单，或对应的基准与派生节点",
      );
    const diff = (a: (number | null)[], b: (number | null)[], scale = 1) =>
      a.map((v, i) =>
        v === null || b[i] == null ? null : (b[i]! - v) * scale,
      );
    return {
      before,
      after,
      // A compatible game/menu alone is not provenance for a lock experiment.
      relation: linked ? "direct-derivation" : studyId === otherStudyId ? "same-study" : "matching-game",
      weighting: "each-policy-own-reach",
      delta: {
        ev: diff(before.ev, after.ev),
        eq: diff(before.eq, after.eq),
        frequencyPp:
          before.frequencies && after.frequencies
            ? diff(before.frequencies, after.frequencies, 100)
            : null,
      },
    };
  }
  return { list, inspect, compare };
}
