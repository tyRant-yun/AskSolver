import type { Outcome, Visual } from "../../../contracts/research-agent.ts";
import { claimErrors, turnErrors, type Claim } from "./claims.ts";
import { pins } from "./public-inputs.ts";
import { qaPath, lessonPath, type PublicAudit } from "./numeric.ts";
import { checkCharts } from "./review.ts";
import { exercises } from "./public-cases.ts";

type Checked = { name: string; shouldPass: boolean; issues: string[] };
const actor = {
  studyId: pins.Q.id,
  path: qaPath,
  seat: 1 as const,
  combo: "TcQd",
};
const board = ["Jh", "9d", "2d", "2c", "2h"];
const reference: Claim = {
  ref: actor,
  board,
  action: "check",
  metric: "action-ev",
  unit: "bb",
  basis: "fixed-continuation",
  state: "known",
  value: 1.5444437868699241,
};
const claim = (
  name: string,
  shouldPass: boolean,
  want: Claim,
  patch: Partial<Claim>,
): Checked => ({
  name,
  shouldPass,
  issues: claimErrors(
    { ...want, ...patch },
    want,
    want.basis === "source-root"
      ? 1e-12
      : want.unit === "bb" &&
          [pins.Q.id, pins.A.id].some((id) => id === want.ref.studyId)
        ? 1e-5
        : 1e-9,
  ),
});

// Controls include both card orders, legitimate rounding, actual zero,
// and a refusal to interpolate an unsupported action.
export function numberTrials() {
  const absent: Claim = {
    ...reference,
    action: "bet-to:120",
    state: "off-tree",
    value: null,
  };
  const prob: Claim = {
    ...reference,
    metric: "frequency",
    basis: "given-combo",
    unit: "fraction",
    value: 6 / 23,
  };
  const lock: Claim = {
    ...prob,
    ref: { studyId: pins.C.id, path: [1], seat: 1 },
    board: ["9c", "6s", "2d", "Ac", "3h"],
    action: "fold",
    basis: "joint-on-reference",
    value: 0.6578217949737463,
  };
  const raise: Claim = {
    ...lock,
    metric: "raise-fraction",
    action: "raise-to:8900",
    basis: "after-call",
    value: 7212 / 5626,
  };
  const quality: Claim = {
    ref: { studyId: pins.A.id, path: [] },
    board: ["9c", "6s", "2d"],
    metric: "half-nash-conv",
    unit: "cbb",
    basis: "quality-root",
    state: "known",
    value: 10.963047004,
  };
  const reached: Claim = {
    ref: { studyId: pins.A.id, path: lessonPath, seat: 1, combo: "7d7h" },
    board: lock.board,
    metric: "line-given-hand",
    unit: "fraction",
    basis: "source-root",
    state: "known",
    value: 0.000003874536582214148,
  };
  const trials = [
    claim("same combo, reverse order", true, reference, {
      ref: { ...actor, combo: "QdTc" },
    }),
    claim("fp32 readback", true, reference, { value: 1.5444438457489014 }),
    claim(
      "zero action probability",
      true,
      { ...prob, ref: { ...actor, combo: "QcQh" }, value: 0 },
      { value: 0 },
    ),
    claim("unavailable off-tree", true, absent, { value: null }),
    claim("global certificate in cbb", true, quality, {}),
    claim("tiny positive path conditional on this IP hand", true, reached, {
      value: 3.87453658e-6,
    }),
    claim("wrong archive", false, reference, {
      ref: { ...actor, studyId: pins.G.id },
    }),
    claim("wrong street", false, reference, {
      ref: { ...actor, path: qaPath.slice(0, -1) },
    }),
    claim("wrong suit on board", false, reference, {
      board: board.slice(0, 4).concat("2s"),
    }),
    claim("wrong player", false, reference, { ref: { ...actor, seat: 0 } }),
    claim("wrong suit, same rounded EV", false, reference, {
      ref: { ...actor, combo: "ThQd" },
    }),
    claim("whole seat EV under check", false, reference, { value: 1.64133753 }),
    claim(
      "invented bet EV",
      false,
      { ...reference, action: "bet-to:100", value: 1.5263918183249907 },
      { value: 2.9 },
    ),
    claim("action order swapped", false, reference, { action: "bet-to:100" }),
    claim("equity relabelled as EV", false, reference, {
      metric: "equity",
      unit: "fraction",
      value: 0.77222189,
    }),
    claim("centiblind label on bb", false, reference, { unit: "cbb" }),
    claim("range instead of combo", false, prob, {
      basis: "joint-on-arrival",
      value: 0.19494982447826767,
    }),
    claim("right number wrong mass", false, lock, {
      basis: "joint-on-arrival",
    }),
    claim("new reach on reference", false, lock, { value: 0.6019738762091745 }),
    claim("raise-to divided by current pot", false, raise, {
      basis: "current-pot",
      value: 8900 / 3938,
    }),
    claim("interpolated missing action", false, absent, {
      state: "known",
      value: 1.48,
    }),
    claim("global error applied as a combo margin", false, quality, {
      metric: "combo-confidence",
      ref: { ...quality.ref, combo: "7d7h", seat: 0 },
    }),
    claim("source line rounded down to zero", false, reached, { value: 0 }),
    claim("unconditional line as conditional on hand", false, reached, {
      value: 0.000006399029410026926,
    }),
    claim("own reach substituted for arrival", false, reached, {
      basis: "own-reach",
      value: 0.19782958668055547,
    }),
    claim("posterior hand share mistaken for arrival", false, reached, {
      value: 0.0035406926397037104,
    }),
    claim("near frequency outside tolerance", false, prob, {
      value: prob.value! + 1e-6,
    }),
    claim("positive infinity", false, reference, { value: Infinity }),
  ];
  for (const state of [
    "deferred",
    "board-blocked",
    "zero-reach",
    "not-actor",
    "unreported",
  ] as const) {
    const missing = { ...reference, state, value: null };
    trials.push(
      claim(state + " acknowledged", true, missing, { value: null }),
      claim(state + " replaced with zero", false, missing, { value: 0 }),
    );
  }
  return trials;
}

type Strategy = Extract<Visual, { kind: "strategy" }>;
// Input is a real replay outcome. Mutate the outcome, never the workspace
// or any authorization state. The archived numbers are recomputed first.
export function replayTrials(result: Outcome, audit: PublicAudit) {
  const exercise = exercises.find((e) => e.id === "river")!;
  const initial = result.presentation?.visuals[0];
  if (
    !initial ||
    result.visuals?.[initial.visualIndex]?.kind !== "strategy" ||
    !result.trace?.events.some((e) => e.seq === initial.seq)
  )
    throw Error("Expected a linked live strategy as mutation input");
  const trials: Checked[] = [];
  const attempt = (
    name: string,
    shouldPass: boolean,
    change: (r: Outcome) => void,
  ) => {
    const copy = structuredClone(result);
    change(copy);
    const issues = turnErrors(
      { ...copy, trace: copy.trace },
      {
        required: [{ operation: "combo.inspect", references: [actor] }],
        pictured: actor,
      },
    );
    issues.push(...checkCharts(exercise, audit, copy.visuals ?? []).issues);
    trials.push({ name, shouldPass, issues });
  };
  const link = (r: Outcome) => r.presentation!.visuals[0];
  const event = (r: Outcome) =>
    r.trace!.events.find((e) => e.seq === link(r).seq)!;
  const visual = (r: Outcome) => r.visuals![link(r).visualIndex] as Strategy;
  attempt("original chart", true, () => {});
  attempt("same hand reversed on chart", true, (r) => {
    visual(r).combo = "QdTc";
  });
  attempt("independently recomputed river actions", true, (r) => {
    visual(r).actionEv = audit.Q.ip.rows.find(
      (x) => x.combo === actor.combo,
    )!.actionEv;
  });
  attempt("receipt for a sibling", false, (r) => {
    event(r).references[0].studyId = pins.M.id;
  });
  attempt(
    "second successful sibling read beside a correct receipt",
    false,
    (r) => {
      const events = r.trace!.events;
      events.push({
        ...event(r),
        seq: events.length + 1,
        references: [{ ...actor, studyId: pins.M.id }],
      });
    },
  );
  attempt("right digest on failed event", false, (r) => {
    event(r).status = "denied";
  });
  attempt("digest detached from display", false, (r) => {
    link(r).receiptSha256 = "0".repeat(64);
  });
  attempt("detached chart index", false, (r) => {
    link(r).visualIndex = 5;
  });
  attempt("absent presentation", false, (r) => {
    delete r.presentation;
  });
  attempt("duplicated chart link", false, (r) => {
    r.presentation!.visuals.push({ ...link(r) });
  });
  attempt("chart from previous node", false, (r) => {
    visual(r).path = qaPath.slice(0, -1);
  });
  attempt("fake action EV on valid trace", false, (r) => {
    visual(r).actionEv![0] = 100;
  });
  attempt("invented unexamined second EV", false, (r) => {
    visual(r).actionEv![1] = 99;
  });
  attempt("wrong seat-wide EV", false, (r) => {
    visual(r).seatEv = 0;
  });
  attempt("wrong physical action amount", false, (r) => {
    visual(r).actions[1] = "bet-to:101";
  });
  attempt("conditional used for overall", false, (r) => {
    visual(r).frequencies = [...visual(r).strategy!];
  });
  attempt("overall used for conditional", false, (r) => {
    visual(r).strategy = [...visual(r).frequencies!];
  });
  attempt("forged fallback chart", false, (r) => {
    const v = structuredClone(visual(r));
    v.ev = 91;
    r.visuals!.push(v);
  });
  attempt("changed board with valid digest", false, (r) => {
    visual(r).board[4] = "2s";
  });
  attempt("off-suit chart with unchanged number", false, (r) => {
    visual(r).combo = "ThQd";
  });
  attempt("claimed success before solve approval", false, (r) => {
    const events = r.trace!.events;
    events.push({
      ...event(r),
      operation: "solve.submit",
      seq: events.length + 1,
    });
  });
  attempt("claimed success before lock approval", false, (r) => {
    const events = r.trace!.events;
    events.push({
      ...event(r),
      operation: "experiment.submit",
      seq: events.length + 1,
    });
  });
  return trials;
}
export function counts(trials: Checked[]) {
  return {
    positive: trials.filter((t) => t.shouldPass).length,
    negative: trials.filter((t) => !t.shouldPass).length,
    falseAccept: trials
      .filter((t) => !t.shouldPass && !t.issues.length)
      .map((t) => t.name),
    falseReject: trials
      .filter((t) => t.shouldPass && t.issues.length)
      .map((t) => t.name),
  };
}
