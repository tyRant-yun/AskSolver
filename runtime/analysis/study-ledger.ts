import {
  ledgerFacts,
  type LedgerFacts,
} from "../../contracts/research-ledger.ts";
import type { StudyNode } from "../../contracts/solver/offline-study.ts";
import type { OfflineTurnMenu } from "../../contracts/solver/offline-turn-source.ts";
import {
  actionCommitmentContext,
  actionSizeNumbers,
} from "../../src/modules/analysis/action-label.ts";

type LedgerInput = {
  node: StudyNode;
  rootPotBb: number;
  initialPaidBb: readonly number[];
  paidCbb: readonly number[];
  closedCbb: number;
  stacksBb: [number, number] | null;
  streetStartSpr: number | null;
  history: LedgerFacts["history"];
  menu: OfflineTurnMenu[];
};

// Transition accounting is done only by the archive navigator. Here we
// reconcile its ledger against the authenticated pot before exposing amounts.
export function projectLedgerFacts(input: LedgerInput): LedgerFacts {
  const {
    node,
    rootPotBb,
    initialPaidBb,
    paidCbb,
    closedCbb,
    stacksBb,
    streetStartSpr,
    history,
    menu,
  } = input;
  const validInitial =
    initialPaidBb.length === 2 &&
    initialPaidBb.every(
      (n) =>
        Number.isFinite(n) &&
        n >= 0 &&
        Math.abs(n * 100 - Math.round(n * 100)) < 1e-6,
    );
  const validPaid =
    paidCbb.length === 2 &&
    Number.isSafeInteger(closedCbb) &&
    closedCbb >= 0 &&
    paidCbb.every((n) => Number.isSafeInteger(n) && n >= closedCbb);
  const investedBb = paidCbb.map((n) => (n - closedCbb) / 100);
  const cumulative = paidCbb.map((n) => n / 100);
  const expectedPotBb =
    rootPotBb +
    cumulative.reduce((a, b) => a + b, 0) -
    initialPaidBb.reduce((a, b) => a + b, 0);
  const context = { actor: node.actor, potBb: node.potBb, investedBb };
  const commitments = actionCommitmentContext(context);
  const decision = node.kind === "decision" && node.actor !== null;
  const remaining = node.kind === "terminal" ? null : stacksBb;
  const ownRemaining =
    decision && remaining !== null ? remaining[node.actor!] : null;
  const compatibleMenu =
    !decision ||
    (commitments !== null &&
      node.actions.every((action, index) => {
        if (action === "check") return commitments.outstandingBb === 0;
        if (action === "call") return commitments.outstandingBb > 0;
        if (action === "fold") return true;
        const toCbb = menu[index]?.sizeCbb;
        if (typeof toCbb !== "number" || toCbb <= 0) return false;
        if (action.startsWith("raise-to:") !== commitments.outstandingBb > 0)
          return false;
        const size = actionSizeNumbers(toCbb / 100, context);
        return (
          !!size &&
          (ownRemaining === null || size.addedBb <= ownRemaining + 1e-8)
        );
      }));
  const verified =
    validInitial &&
    validPaid &&
    Math.abs(expectedPotBb - node.potBb) < 1e-6 &&
    compatibleMenu &&
    (!decision ||
      (commitments !== null &&
        (ownRemaining === null ||
          ownRemaining + 1e-8 >= commitments.outstandingBb)));
  const actionable = verified && decision && commitments !== null;
  const behind = verified && remaining !== null ? Math.min(...remaining) : null;
  const actionFacts = node.actions.map((action, index) => {
    const amount = menu[index]?.sizeCbb;
    const toBb =
      typeof amount === "number" && amount >= 0 ? amount / 100 : null;
    const numbers =
      actionable && toBb !== null ? actionSizeNumbers(toBb, context) : null;
    const call = action === "call",
      passive = action === "check" || action === "fold";
    const addedBb = !actionable
      ? null
      : numbers
        ? numbers.addedBb
        : call
          ? commitments!.outstandingBb
          : passive
            ? 0
            : null;
    return {
      index,
      action,
      toBb,
      addedBb,
      increaseAboveCallBb: numbers?.increaseAboveCallBb ?? null,
      relativePotFraction: numbers?.relativePotFraction ?? null,
      relativePotBasis: numbers?.relativePotBasis ?? null,
      allIn: !actionable
        ? null
        : passive
          ? false
          : ownRemaining !== null && addedBb !== null
            ? Math.abs(addedBb - ownRemaining) < 1e-8
            : null,
    };
  });
  return ledgerFacts.parse({
    version: 1,
    status: verified ? "verified" : "unavailable",
    potBb: node.potBb,
    actor: node.actor,
    streetCommitmentsBb: verified ? investedBb : null,
    cumulativeStudyCommitmentsBb: verified ? cumulative : null,
    remainingStacksBb: verified ? remaining : null,
    effectiveRemainingBb: behind,
    currentRemainingStackToPot:
      behind !== null && node.potBb > 0 ? behind / node.potBb : null,
    streetStartSpr: actionable ? streetStartSpr : null,
    outstandingBb: actionable ? commitments!.outstandingBb : null,
    callCostBb:
      actionable && node.actions.includes("call")
        ? commitments!.outstandingBb
        : null,
    history,
    actions: actionFacts,
    basis: "study-relative-commitments; actual-node-menu; no-new-solve",
  });
}
