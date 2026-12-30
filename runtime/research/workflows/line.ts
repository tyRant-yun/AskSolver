import {
  actionResponseQuery,
  actionResponseResult,
} from "../../../contracts/research-action-response.ts";
import { sizes } from "./compare.ts";
import { actionId } from "../../../contracts/research-harness.ts";
import { lineageQuery, lineageResult } from "../../../contracts/research-lineage.ts";
import { comboKey } from "../../../src/modules/analysis/workbench-data.ts";
import { equal, Issue, label, near, verify, type Session, type Target } from "./evidence.ts";

async function response(s: Session, t: Target, action: string) {
  if (t.kind === "range" || s.id.actor !== s.id.seat)
    throw new Issue("response", "NEED_ACTING_COMBO_OR_CLASS");
  if (s.requestedValues) sizes(s);
  const query = actionResponseQuery.parse({ ...s.at, target: t, action });
  const { raw, source } = await s.read("action.response", query);
  const r = actionResponseResult.safeParse(raw).data;
  verify(r && equal(r.query, query));
  s.match(r.parent);
  const subject = label(t),
    h = r.hero;
  if (t.kind === "combo" && s.active && comboKey(s.active.combo) === subject)
    verify(
      near(h.parentCompatibleJointMass, s.active.jointMass) &&
        h.actualBetFrequency !== null &&
        !!s.active.strategy &&
        near(h.actualBetFrequency, s.active.strategy[r.actionIndex]),
    );
  if (r.status !== "complete-observed" || !r.coverage.compatibleMassReconciled)
    s.gap("response", "RESPONSE_COVERAGE_INCOMPLETE");
  if (h.actualBetFrequency !== null)
    s.fact(
      source,
      "hero.actualBetFrequency",
      subject,
      "frequencyPct",
      h.actualBetFrequency * 100,
      "pct",
      "parent-compatible-joint-mass=" + h.parentCompatibleJointMass,
      action,
    );
  // The actual child range is the joint response to the entire weighted
  // bet, not the conditional response to one hand. The reader reconciles
  // this row against all child actions and the parent's betting mass.
  if(s.requestedValues && r.actualChildRange.recordedFrequencies && r.actualChildRange.recordedJointMass>0) {
    const all=r.actualChildRange.recordedFrequencies;
    verify(all.length===r.child.actions.length && Math.abs(all.reduce((a,b)=>a+b,0)-1)<1e-5);
    all.forEach((v,i)=>s.fact(source,"actualChildRange.recordedFrequencies["+i+"]",
      "range","childResponsePct",v*100,"pct","actual-bet-child-mass="+r.actualChildRange.recordedJointMass,r.child.actions[i]));
    s.fact(source,"query.action","range","responseBet",action,"text","actual-bet-menu",action);
  }
  const d = r.actualSelectedBet;
  if (!d.expectedCompatibleMass) throw new Issue("response", "NO_ACTUAL_BET_SUPPORT");
  // One exact combo lets us condition out its own reach and bet weight.
  // For a class, card removal depends on the member. There is no single
  // opponent denominator for that mixture.
  if (s.requestedValues && r.status==="complete-observed" && r.coverage.compatibleMassReconciled) {
    if(t.kind==="combo" && h.combos.length===1) {
      const row=h.combos[0];
      verify(comboKey(row.combo)===subject && row.compatibleOpponentMass>0 && near(row.compatibleOpponentMass*row.reach*(row.betProbability??0),d.expectedCompatibleMass));
      s.fact(source,"hero.combos[0].compatibleOpponentMass",subject,"responseOpponentMass",row.compatibleOpponentMass,"weight","opponent-reach-compatible-with-combo",action,r.removal);
    }
    if (r.actualChildRange.recordedJointMass>0 && r.actualChildRange.recordedFrequencies)
      s.fact(source,"actualChildRange.recordedJointMass","range","responseJointMass",r.actualChildRange.recordedJointMass,"weight","whole-bet-child-joint-mass",action);
  }
  const den = "actual-selected-" + action + "-compatible-mass=" + d.expectedCompatibleMass;
  if (d.coverage !== null)
    s.fact(
      source,
      "actualSelectedBet.coverage",
      subject,
      "responseCoveragePct",
      d.coverage * 100,
      "pct",
      den,
      action,
    );
  for (const [i, a] of d.actions.entries()) {
    const path = "actualSelectedBet.actions[" + i + "].";
    if (a.shareOfExpectedCompatibleMass !== null)
      s.fact(
        source,
        path + "shareOfExpectedCompatibleMass",
        subject,
        "responsePct",
        100 * a.shareOfExpectedCompatibleMass,
        "pct",
        den,
        a.action,
      );
    if (a.kind === "fold") continue;
    for (const [j, m] of a.made.entries()) {
      if (m.shareWithinAction !== null)
        s.fact(
          source,
          path + "made[" + j + "].shareWithinAction",
          subject,
          "opponentMade." + m.relation + "Pct",
          100 * m.shareWithinAction,
          "pct",
          "current-made-rank-only; " + action + " -> " + a.action + " mass=" + a.mass,
          a.action,
        );
    }
  }
}

export async function explainLine(s: Session) {
  const actions = s.requestedActions();
  const targets = s.targets(s.current || s.hand ? ["current"] : ["range"]);
  if (targets.length !== 1) throw new Issue("line", "ONE_LINE_TARGET_REQUIRED");
  if (s.id.path.length > 24) throw new Issue("line", "PREFIX_LIMIT");
  const target = targets[0],
    key = label(target);
  // A bounded supplemental response lookup must not consume its single
  // available read on unrelated line history.
  if (s.requestedValues && s.plan.metrics?.includes("response") && !s.plan.metrics.includes("reach")) {
    if (actions.length !== 1 || !actions[0].includes("-to:"))
      throw new Issue("response", "AMBIGUOUS_ACTION_SIZE");
    await response(s,target,actions[0]);
    return;
  }
  const query = lineageQuery.parse({ ...s.at, target, includeValues: false, includeActionReach: true });
  const ledger = s.ledger;
  if (!ledger || ledger.status !== "verified") throw new Issue("line", "LEDGER_UNAVAILABLE");
  verify(
    equal(
      ledger.history.map((h) => (h.kind === "deal" ? h.card : h.index)),
      s.id.path,
    ) &&
      ledger.actor === s.id.actor &&
      ledger.potBb === s.node.potBb,
  );
  const { raw, source } = await s.read("range.lineage", query);
  const r = lineageResult.safeParse(raw).data;
  verify(
    r &&
      r.studyId === s.id.studyId &&
      r.gameId === s.id.gameId &&
      r.seat === s.id.seat &&
      r.scope === s.id.scope &&
      r.encoding === s.id.encoding &&
      equal(r.target, query.target) &&
      equal(r.path, s.id.path) &&
      r.includeValues !== true &&
      r.includeActionReach === true,
  );
  if (r.status === "partial") throw new Issue("line", r.stop ?? "INCOMPLETE_LINE");
  verify(r.harnessIdentity && r.steps.length === s.id.path.length + 1);
  s.match(r.harnessIdentity);
  const last = r.steps.at(-1)!;
  verify(last.absoluteReach !== null && near(last.absoluteReach, s.node.absoluteReach));
  if (target.kind === "combo" && s.active && key === comboKey(s.active.combo) && last.jointMass !== null)
    verify(near(last.jointMass, s.active.jointMass));
  for (const [i, p] of r.steps.entries()) {
    const path = "steps[" + i + "].",
      step = i === 0 ? undefined : ledger.history[i - 1],
      h = p.incoming;
    verify(
      equal(p.path, s.id.path.slice(0, i)) &&
        equal(p.board, [...s.id.rootBoard, ...p.path.filter((x) => typeof x === "string")]),
    );
    if (!step) verify(h === null);
    else if (step.kind === "deal") verify(h?.kind === "chance" && h.card === step.card);
    else
      verify(
        h &&
          h.kind === (step.actor === s.id.seat ? "own-action" : "opponent-action") &&
          actionId.safeParse(h.action).success &&
          h.actor === step.actor &&
          h.action === step.action,
      );
    if (h?.kind === "own-action" && h.selectedJointWeightedFrequency !== null)
      verify(h.selectedJointWeightedFrequency <= 1 + 1e-7);
    if (target.kind === "combo" && p.reach !== null && p.opponentMass !== null && p.jointMass !== null)
      verify(near(p.reach * p.opponentMass, p.jointMass));
    // Keep the full line in its trace. Bound inline facts to the root and
    // the most recent decisions even for a long betting history.
    if (i && i < r.steps.length - 7) continue;
    const name = key + "@" + i,
      incoming = h?.kind === "chance" ? h.card : h?.action;
    if (h)
      s.fact(
        source,
        path + "incoming",
        name,
        "lineStep",
        h.kind === "chance" ? h.card : (h.actor === 0 ? "OOP " : "IP ") + h.action,
        "text",
        "step=" + i,
        incoming,
      );
    if (h?.kind === "own-action" && h.selectedJointWeightedFrequency !== null)
      s.fact(
        source,
        path + "incoming.selectedJointWeightedFrequency",
        name,
        "incomingFrequencyPct",
        h.selectedJointWeightedFrequency * 100,
        "pct",
        "prior-target-compatible-joint-mass",
        incoming,
      );
    if (p.absoluteReach !== null) {
      verify(p.absoluteReach <= 1);
      s.fact(
        source,
        path + "absoluteReach",
        name,
        "absoluteReachPct",
        100 * p.absoluteReach,
        "pct",
        "study-root-including-chance",
      );
    }
    if (p.jointMass !== null)
      s.fact(
        source,
        path + "jointMass",
        name,
        "jointMass",
        p.jointMass,
        "weight",
        "compatible-joint-reach",
      );
    if (p.jointShare !== null) {
      verify(
        p.rangeJointMass && p.jointMass !== null && near(p.jointShare, p.jointMass / p.rangeJointMass),
      );
      s.fact(
        source,
        path + "jointShare",
        name,
        "sharePct",
        100 * p.jointShare,
        "pct",
        "node-range-joint-mass=" + p.rangeJointMass,
      );
    }
    if (p.missing)
      s.fact(source, path + "missing", name, "missingCombos", p.missing, "count", "not-zero");
    if (p.zeroOwnAction)
      s.fact(
        source,
        path + "zeroOwnAction",
        name,
        "lostOnOwnAction",
        p.zeroOwnAction,
        "count",
        "verified-archived-rows",
      );
  }
  if (r.actionLine?.state === "ready") {
    const a = r.actionLine;
    verify(near(a.probability, a.numerator / a.denominator));
    s.fact(
      source,
      "actionLine.probability",
      key,
      "actionLineReachPct",
      a.probability * 100,
      "pct",
      "conditioned-on-board; " + a.numerator + "/" + a.denominator,
    );
  } else s.gap("actionLineReachPct", r.actionLine?.reason ?? "ACTION_LINE_UNAVAILABLE");
  if (actions.length > 1) s.gap("action", "AMBIGUOUS_ACTION_SIZE");
  else if (actions[0]?.includes("-to:")) await response(s, target, actions[0]);
  s.display("lineage", target);
}
