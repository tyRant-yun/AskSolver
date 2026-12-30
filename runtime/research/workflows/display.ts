import { operations } from "../../../contracts/research.ts";
import { researchOpAllowed } from "../../../contracts/research-grant.ts";
import { handClass, presentationPanel } from "../../../contracts/research-harness.ts";
import { studyCombo } from "../../../contracts/solver/offline-study.ts";
import { comboKey } from "../../../src/modules/analysis/workbench-data.ts";
import { hiddenValues } from "../coach-value-policy.ts";
import { position, samePosition, type Position } from "../small-model-position.ts";
import { WorkflowError } from "./model.ts";
import { permitsNavigation } from "./planner.ts";
import { active, type WorkflowHost } from "./reads.ts";
import type { Lesson, WorkflowPlan } from "./protocol.ts";

// The renderer gets one explicit destination. Additional displays are
// in-answer visualizations from the host registry, never scripted clicks.
// Ignore any tool arguments, IDs or URLs attached to lesson display hints.
export async function present(host: WorkflowHost, p: Position, plan: WorkflowPlan, lesson: Lesson) {
  const { policy, q, budget } = host;
  if (!plan.show?.length) return "skipped";
  if (
    !host.session ||
    !permitsNavigation(q.question) ||
    hiddenValues(policy) ||
    policy.ev.access !== "on-demand" ||
    policy.eq.access !== "on-demand"
  )
    return "unconfirmed";
  const kind = plan.show.find((k) => lesson.displays.some((d) => d.kind === k && d.factIds.length));
  const panel = presentationPanel.safeParse(kind).data;
  if (!panel) return "unconfirmed";
  const { studyId, path, seat } = p.id;
  const subject = plan.subjects?.find(
    (s) =>
      studyCombo.safeParse(s).success || handClass.safeParse(s).success || s === "class" || s === "combo",
  );
  const named = studyCombo.safeParse(subject).data;
  const hand = handClass.safeParse(subject).data ?? (subject === "class" ? p.focus?.hand : undefined);
  const specific = panel === "ev" || panel === "lineage" || panel === "strategy";
  const selection = hand && panel !== "ev" ? { hand } : { combo: named ?? p.focus?.combo };
  const target = operations["view.show"].safeParse({
    studyId,
    path,
    panel,
    ...(panel === "report" ? {} : { seat, ...(specific ? selection : {}) }),
  });
  if (!target.success || !researchOpAllowed(q, "view.show", target.data)) return "unconfirmed";
  active(host);
  if (!budget.countSemantic()) return "unconfirmed";
  const end = host.latency.begin("tool", "view.show");
  try {
    const result = await host.execute("view.show", target.data, "workflow");
    host.guard();
    if (!result.ok) {
      if (result.code === "EVIDENCE_MISMATCH") throw new WorkflowError("stale");
      end("error");
      return "unconfirmed";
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
    budget.verified("view.show");
    end("ok");
    return panel === "report" ? "unconfirmed" : "shown";
  } catch (e) {
    end(host.signal.aborted ? "cancelled" : "error");
    host.guard();
    if (e instanceof WorkflowError) throw e;
    return "unconfirmed";
  }
}
