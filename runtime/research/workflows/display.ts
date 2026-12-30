import { operations } from "../../../contracts/research.ts";
import { researchOpAllowed } from "../../../contracts/research-grant.ts";
import { handClass, presentationPanel } from "../../../contracts/research-harness.ts";
import { studyCombo } from "../../../contracts/solver/offline-study.ts";
import { comboKey } from "../../../src/modules/analysis/workbench-data.ts";
import { hiddenValues } from "../coach-value-policy.ts";
import { position, samePosition, type Position } from "../small-model-position.ts";
import { WorkflowError, type Audit } from "./model.ts";
import { sameImmutable } from "../turn-recovery.ts";
import { openingRequest, openingStatus } from "./presentation.ts";
import { permitsNavigation } from "./planner.ts";
import { active, type WorkflowHost } from "./reads.ts";
import type { Lesson, WorkflowPlan } from "./protocol.ts";

// The renderer gets one explicit destination. Additional displays are
// in-answer visualizations from the host registry, never scripted clicks.
// Ignore any tool arguments, IDs or URLs attached to lesson display hints.
export async function present(host: WorkflowHost, p: Position, plan: WorkflowPlan, lesson: Lesson, audit?: Pick<Audit, "displayIssue">) {
  const missing = (reason: NonNullable<Audit["displayIssue"]>) => {
    if (audit) audit.displayIssue = reason;
    return "unconfirmed" as const;
  };
  const { policy, q, budget } = host;
  if (!plan.show?.length) return "skipped";
  if (
    !host.session ||
    !(host.interpretation ? host.interpretation.layout === "inline" && plan.show.length === 1 && host.interpretation.panel === plan.show[0] : permitsNavigation(q.question)) ||
    hiddenValues(policy) ||
    policy.ev.access !== "on-demand" ||
    policy.eq.access !== "on-demand"
  )
    return missing("access");
  const requested = lesson.displays
    .map((_, i) => openingRequest(lesson, i, true, host.sameTarget()))
    .find((req) => req && plan.show!.includes(req.input.panel));
  // A desktop attempt must have a live object from the current teaching
  // service. An unbound/deserialized lesson cannot navigate.
  if (host.issued && !requested) return missing("unbound");
  const kind = plan.show.find((k) => lesson.displays.some((d) => d.kind === k && d.factIds.length));
  const panel = requested?.input.panel ?? presentationPanel.safeParse(kind).data;
  if (!panel) return missing("target");
  const { studyId, path, seat } = p.id;
  const subject = plan.subjects?.find(
    (s) =>
      studyCombo.safeParse(s).success || handClass.safeParse(s).success || s === "class" || s === "combo",
  );
  const named = studyCombo.safeParse(subject).data;
  const hand = handClass.safeParse(subject).data ?? (subject === "class" ? p.focus?.hand : undefined);
  const specific = panel === "ev" || panel === "lineage" || panel === "strategy";
  const selection = hand && panel !== "ev" ? { hand } : { combo: named ?? p.focus?.combo };
  const target = operations["view.show"].safeParse(
    requested?.input ?? {
      studyId,
      path,
      panel,
      ...(panel === "report" ? {} : { seat, ...(specific ? selection : {}) }),
    },
  );
  if (!target.success || !researchOpAllowed(q, "view.show", target.data)) return missing("grant");
  const input = target.data;
  if (
    input.studyId !== studyId ||
    JSON.stringify(input.path) !== JSON.stringify(path) ||
    (input.seat !== undefined && input.seat !== seat) ||
    (input.combo &&
      ![p.focus?.combo, ...(plan.subjects ?? [])].some(
        (c) => c && comboKey(c) === comboKey(input.combo!),
      )) ||
    (input.hand && ![p.focus?.hand, ...(plan.subjects ?? [])].includes(input.hand) && subject !== "class")
  )
    return missing("identity");
  active(host);
  if (!budget.countSemantic()) return missing("budget");
  const end = host.latency.begin("tool", "view.show");
  try {
    const result = await host.execute("view.show", target.data, "workflow");
    host.guard();
    if (!result.ok) {
      if (result.code === "EVIDENCE_MISMATCH") throw new WorkflowError("stale");
      end("error");
      return missing("execution");
    }
    // execute only succeeds after the display ACK and a checked view.current.
    // The chance panel has no typed, seated target. Keep its weaker status
    // separate rather than claiming that a typed render proof was received.
    const data = result.data as { status?: string; screen?: unknown };
    const fresh = position(data.screen, policy);
    const focus = fresh?.focus;
    if (
      data.status !== "shown" ||
      !fresh ||
      !focus ||
      !samePosition(p, fresh) ||
      focus.panel !== panel ||
      (panel !== "report" && focus.seat !== seat) ||
      (target.data.combo && comboKey(target.data.combo) !== comboKey(focus.combo ?? "")) ||
      (target.data.hand && target.data.hand !== focus.hand)
    )
      throw new WorkflowError("stale");
    if (host.issued && panel !== "report") {
      const issued = host.issued();
      // Use the independently issued proof, never values copied from the
      // renderer. The host may have materialized the same deferred policy.
      if (
        !requested ||
        !issued ||
        !sameImmutable(issued.proof.identity, requested.proof.identity) ||
        issued.proof.panel !== requested.proof.panel ||
        issued.proof.hand !== requested.proof.hand ||
        comboKey(issued.proof.combo ?? "") !== comboKey(requested.proof.combo ?? "") ||
        openingStatus(
          { ...requested, proof: issued.proof },
          issued.id,
          issued.ack,
          data.screen,
          issued.issuedRevision,
        ) !== "rendered"
      )
        throw new WorkflowError("stale");
    }
    budget.verified("view.show");
    end("ok");
    return panel === "report" ? missing("report") : "shown";
  } catch (e) {
    end(host.signal.aborted ? "cancelled" : "error");
    host.guard();
    if (e instanceof WorkflowError) throw e;
    return missing("execution");
  }
}
