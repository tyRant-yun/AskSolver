import { ledgerFacts } from "../../contracts/research-ledger.ts";
import {
  nodeMetricFacts,
  comboMetricFacts,
} from "../../contracts/research-metric-facts.ts";
import {
  cardFacts,
  handCardFacts,
  type CardFacts,
  type HandCardFacts,
} from "../../contracts/research-card-facts.ts";
import type {
  StudyNode,
  StudyRow,
} from "../../contracts/solver/offline-study.ts";
import { classifyCombo } from "../../src/modules/analysis/hand-classification.ts";
import {
  comboHand,
  comboKey,
} from "../../src/modules/analysis/workbench-data.ts";
import { validatedRowAvailability } from "../analysis/offline-study.ts";

// Only the selected archived combo, never all 1326 rows. Nominal completions
// exclude visible cards, not unseen opponent holdings, and do not imply wins.
export function comboCardFacts(
  node: StudyNode,
  seat: 0 | 1,
  row: StudyRow,
  valueStatus?: "deferred" | "equity-ready" | "ready" | "stored-deferred",
): CardFacts {
  const rowAvailability = validatedRowAvailability(
    row,
    seat === node.actor,
    node.actions.length,
    valueStatus==="equity-ready"?"equity-only":valueStatus === "deferred" || valueStatus==="stored-deferred",
  );
  const availability =
    rowAvailability === "available" && node.kind !== "decision"
      ? "non-decision"
      : rowAvailability;
  const category = classifyCombo(row.combo, node.board, true);
  if (!category !== row.blocked)
    throw Object.assign(
      Error("Card classification disagrees with archive board"),
      { code: "OFFLINE_ARCHIVE_INVALID" },
    );
  const classification =
    category &&
    (() => {
      const suitSet = new Set(["c", "d", "h", "s"]);
      const flushDraw = (category.flushDraw ?? []).map(({ suit, ...rest }) => {
        if (!suitSet.has(suit)) throw Error("Invalid suit");
        return { ...rest, suit: suit as "c" | "d" | "h" | "s" };
      });
      const nominalCompletionCards = [
        ...new Set([
          ...(category.straightDraw?.completions.flatMap((r) => r.cards) ?? []),
          ...flushDraw.flatMap((r) => r.cards),
        ]),
      ].sort();
      return {
        made: category.made,
        details: category.details,
        draws: category.draws,
        straightDraw: category.straightDraw ?? null,
        flushDraw,
        nominalStraightOrFlushCompletionCards: nominalCompletionCards,
        nominalStraightOrFlushCompletionCount: nominalCompletionCards.length,
      };
    })();
  return cardFacts.parse({
    version: 1,
    board: node.board,
    combo: row.combo,
    street:
      node.board.length === 3
        ? "flop"
        : node.board.length === 4
          ? "turn"
          : "river",
    availability,
    classification,
    completionMeaning: "visible-card-geometry-only",
  });
}

export function classCardFacts(
  node: StudyNode,
  seat: 0 | 1,
  hand: string,
  rows: readonly StudyRow[],
  valueStatus?: "deferred" | "equity-ready" | "ready" | "stored-deferred",
): HandCardFacts {
  const members = rows.filter((row) => comboHand(row.combo) === hand);
  if (
    members.some((row) => row.handClass !== hand) ||
    new Set(members.map((row) => comboKey(row.combo))).size !== members.length
  )
    throw Object.assign(Error("Invalid archived hand class rows"), {
      code: "OFFLINE_ARCHIVE_INVALID",
    });
  return handCardFacts.parse({
    version: 1,
    hand,
    coverage: "archived-rows-only",
    rows: members.map((row) => comboCardFacts(node, seat, row, valueStatus)),
  });
}

// A large historical response may be truncated for the model; retain the
// selected card facts and their enclosing identity atomically.
export function retainedCardFacts(data: unknown) {
  if (!data || typeof data !== "object") return {};
  const wrapper = data as Record<string, unknown>;
  if (wrapper.ok === false) return {};
  const raw = wrapper.ok === true ? wrapper.data : data;
  if (!raw || typeof raw !== "object") return {};
  const source = raw as Record<string, unknown>;
  const facts = source.facts as Record<string, unknown> | undefined;
  const parsed = cardFacts.safeParse(source.cardFacts ?? facts?.cardFacts);
  const hand = handCardFacts.safeParse(
    source.handCardFacts ?? facts?.handCardFacts,
  );
  const node = source.node as Record<string, unknown> | undefined;
  const metric = nodeMetricFacts.safeParse(
    source.metricFacts ?? facts?.metricFacts ?? node?.metricFacts,
  );
  const comboMetric = comboMetricFacts.safeParse(
    source.comboMetricFacts ?? facts?.comboMetricFacts,
  );
  const ledger = ledgerFacts.safeParse(
    source.ledgerFacts ?? facts?.ledgerFacts ?? node?.ledgerFacts,
  );
  if (
    !parsed.success &&
    !hand.success &&
    !metric.success &&
    !comboMetric.success &&
    !ledger.success
  )
    return {};
  const metricBlock = {
    ...(metric.success ? { retainedNodeMetricFacts: metric.data } : {}),
    ...(comboMetric.success
      ? { retainedComboMetricFacts: comboMetric.data }
      : {}),
  };
  // Very large action menus must not defeat the bounded model-input contract.
  // Keep the global quality and support summary, explicitly not the whole menu.
  const retainedMetrics =
    JSON.stringify(metricBlock).length <= 20000
      ? metricBlock
      : {
          ...(metric.success
            ? {
                retainedNodeMetricSummary: {
                  version: metric.data.version,
                  quality: metric.data.quality,
                  actionCount: metric.data.actions.length,
                  actionsOmitted: true,
                },
              }
            : {}),
          ...(comboMetric.success
            ? {
                retainedComboMetricSummary: {
                  version: comboMetric.data.version,
                  kind: comboMetric.data.kind,
                  scope: comboMetric.data.scope,
                  encoding: comboMetric.data.encoding,
                  positiveSupportIndices:
                    comboMetric.data.positiveSupportIndices,
                  supportedActionEvSpreadBb:
                    comboMetric.data.supportedActionEvSpreadBb,
                  currentComboEvBb: comboMetric.data.currentComboEvBb,
                  ...(comboMetric.data.supportedActionEvSpreadCause
                    ? {
                        supportedActionEvSpreadCause:
                          comboMetric.data.supportedActionEvSpreadCause,
                      }
                    : {}),
                  actionCount: comboMetric.data.actions.length,
                  actionsOmitted: true,
                },
              }
            : {}),
        };
  return {
    ...retainedMetrics,
    ...(ledger.success
      ? JSON.stringify(ledger.data).length <= 12000
        ? { retainedLedgerFacts: ledger.data }
        : {
            retainedLedgerSummary: {
              ...ledger.data,
              actions: undefined,
              actionCount: ledger.data.actions.length,
              actionsOmitted: true,
            },
          }
      : {}),
    ...(parsed.success ? { retainedCardFacts: parsed.data } : {}),
    ...(hand.success ? { retainedHandCardFacts: hand.data } : {}),
    cardFactsEvidence:
      source.evidence ??
      source.focus ??
      (source.node as Record<string, unknown> | undefined)?.evidence ??
      null,
    cardFactsRevision: source.revision ?? null,
  };
}
