import { z } from "zod";
import {
  studyChanceMenu,
  type StudyNode,
} from "../../contracts/solver/offline-study.ts";
import type { OfflineStudies } from "../analysis/offline-study.ts";
import { fixedEquityCapability } from "./equity-evidence.ts";
import { problem, type observations, type Cpu } from "./observe.ts";

const reportSchema = z.object({
  chance: z.boolean(),
  contributions: z.boolean(),
  evBreakdown: z.boolean(),
});
interface Reports {
  reportCapabilities?(studyId: string): Promise<unknown>;
}
const unavailable = { chance: false, contributions: false, evBreakdown: false };
export async function reportSupport(
  studies: OfflineStudies,
  studyId: string,
  policy: boolean,
) {
  // A policy may have a complete chance reader while its independent EV jobs
  // remain deferred or over budget. Never infer support from the EV status.
  const host: Reports = studies as Reports;
  if (typeof host.reportCapabilities === "function") {
    const result = reportSchema.safeParse(
      await host.reportCapabilities(studyId),
    );
    if (!result.success)
      throw problem("EVIDENCE_MISMATCH", "档案报告能力无法核实。");
    return result.data;
  }
  // The original host explicitly supports only stream and S1 reports.
  // On older builds use the same verified desktop view, with no metric signal.
  if (policy || typeof studies.view !== "function") return unavailable;
  const { study } = await studies.view("study-" + studyId, null, null);
  const stored =
    study.reports === true &&
    study.scope === "complete-tree" &&
    !("profile" in study && study.profile === "fixed-policy-lazy/1");
  return {
    chance: study.reports === true,
    contributions: stored,
    evBreakdown: stored,
  };
}

export async function readerCapabilities(
  studies: OfflineStudies,
  cpu: Cpu | undefined,
  read: ReturnType<typeof observations>,
  studyId?: string,
) {
  if (studyId) {
    const { observation: root } = await read.inspect(studyId, []);
    const policy = root.valueMethod === "fixed-policy-only-not-re-solved";
    const available = await fixedEquityCapability(studies, studyId);
    return {
      reports: {
        ...(root.reportCapabilities ??
          (await reportSupport(studies, studyId, policy))),
        dealProbabilities:
          policy && root.board.length < 5 && typeof studies.view === "function",
      },
      equity: {
        available,
        verification: available ? "verified" : "unavailable",
      },
      scope: "study",
    };
  }
  // Discovery for MCP listTools must not open every file or promise results.
  // Closed managed sources are candidates only. Every query reauthenticates.
  const available = await fixedEquityCapability(studies);
  const candidates =
    cpu?.catalog?.list?.().entries.filter((e) => e.available && !e.trash) ?? [];
  const canOpenEquity =
    !!cpu?.host?.policyHost &&
    cpu.host.policyHost.evaluationProtocol === "fixed-policy-hybrid/1" &&
    typeof studies.researchEquity === "function" &&
    typeof studies.hasFixedPolicyEquity === "function" &&
    candidates.some(
      ({ receipt: r }) =>
        r.analysisProfile === "fixed-policy-lazy/1" &&
        r.sourceKind !== "locked-river-window/1" &&
        r.layout !== "policy-explicit-river-window/1",
    );
  const native = (await studies.catalog?.())?.entries ?? [];
  const legacy =
    candidates.some(
      (e) =>
        e.receipt.analysisProfile !== "fixed-policy-lazy/1" &&
        ["s1", "s2", "full", "standard"].includes(e.receipt.mode),
    ) || native.length > 0;
  const dealProbabilities =
    !!cpu?.host?.policyHost &&
    typeof studies.view === "function" &&
    candidates.some(
      ({ receipt: r }) =>
        r.analysisProfile === "fixed-policy-lazy/1" && r.board.length < 5,
    );
  const chance =
    legacy ||
    (dealProbabilities &&
      typeof (studies as Reports).reportCapabilities === "function");
  return {
    reports: {
      chance,
      dealProbabilities,
      contributions: legacy,
      evBreakdown: legacy,
    },
    equity: {
      available,
      verification: available
        ? "verified"
        : canOpenEquity
          ? "on-open"
          : "unavailable",
    },
    scope: "library-candidates",
  };
}

// The original DesktopV1 reader exposes authenticated probabilities in the
// public-card picker even when there is no conditional strategy report panel.
// Never query the EV lane or invent child metrics for this subset.
export async function physicalDeals(
  studies: OfflineStudies,
  key: string,
  path: string,
  node: StudyNode & { studyId: string; contextId: string },
  signal?: AbortSignal,
) {
  signal?.throwIfAborted();
  const view = await studies.view(key, path, null);
  signal?.throwIfAborted();
  const same = (a: unknown, b: unknown) =>
    JSON.stringify(a) === JSON.stringify(b);
  const fail = () => problem("EVIDENCE_MISMATCH", "公共牌菜单与原研究不符。");
  if (
    view.kind !== "chance" ||
    view.identity !== node.studyId ||
    view.study.contextId !== node.contextId ||
    view.study.gameId !== node.gameId ||
    view.study.absoluteReach !== node.absoluteReach ||
    view.path.join(".") !== path ||
    !same(view.study.path, node.path) ||
    !same(view.publicBoard, node.board)
  )
    throw fail();
  const menu = studyChanceMenu.safeParse({
    schema: "chance-menu/1",
    gameId: node.gameId,
    board: node.board,
    path: node.path,
    absoluteReach: node.absoluteReach,
    probabilityStatus: node.absoluteReach ? "known" : "unreachable",
    cards: view.menu.map((item) => ({
      card: item.card,
      probability: item.frequency,
    })),
  });
  if (!menu.success) throw fail();
  return {
    key,
    path,
    coverage: "physical-deals" as const,
    probabilityStatus: menu.data.probabilityStatus,
    cards: menu.data.cards,
  };
}
