import { z } from "zod";
import {
  researchLesson,
  validLesson,
  type ResearchLesson,
} from "../../../contracts/research-lesson.ts";
import { comboHand } from "../../../src/modules/analysis/workbench-data.ts";
import { matchesSheet } from "../../../contracts/research-contributions.ts";
import { noChart } from "../../../contracts/research-composition.ts";
import {
  researchTrace,
  visual,
  type ResearchTrace,
  type Visual,
} from "../../../contracts/research-agent.ts";
import {
  handClass,
  presentationAck,
  presentationTarget,
} from "../../../contracts/research-harness.ts";
import { operations, researchFocus } from "../../../contracts/research.ts";
import type { PresentationPlan } from "../../../contracts/research-presentation.ts";
import type { presentationRegistry } from "../agent-presentation.ts";
import type { Analysis, Lesson } from "./protocol.ts";
import {
  comboKey,
  geometry,
  key,
  object,
  same,
  type Position,
  type Reading,
} from "./lesson-evidence.ts";
import {
  cardLabels,
  type CardKind,
  type LessonRow,
  type LessonSnapshot,
  type Opening,
} from "../../../src/modules/analysis/lesson/model.ts";

type Target = z.infer<(typeof operations)["view.show"]>;
export type CardOption = { kind: CardKind; rows: Reading[]; target?: Target };
const kinds: Record<CardKind, string[]> = {
  // These projections require separately checked denominators and sources.
  line: [], response: [],
  "action-ev": [
    "ev",
    "actionev",
    "actionevcomparison",
    "values",
    "valuescompare",
    "strategyev",
  ],
  frequency: [
    "strategy",
    "frequency",
    "frequencies",
    "strategyfrequency",
    "strategycompare",
    "combovsrange",
    "combovsrangefrequency",
  ],
  equity: [
    "eq",
    "equity",
    "rangeequity",
    "equitycurve",
    "equitydistribution",
    "percentiles",
  ],
  range: ["range", "ranges", "matrix", "rangereport", "lineage"],
  chance: ["chance", "report", "chancecompare", "chancereport", "boardreport"],
  contributions: [
    "contributions",
    "evcontributions",
    "evbreakdown",
    "combocontributions",
  ],
};
function accepts(kind: CardKind, r: Reading) {
  switch (kind) {
    case "line": case "response": return false;
    case "frequency":
      return r.measure === "frequency";
    case "action-ev":
      return (
        r.measure === "actionEv" ||
        (r.measure === "ev" && r.source.op !== "chance.report")
      );
    case "equity":
      return (
        r.measure === "quantile" ||
        (r.measure === "equity" && r.source.op !== "chance.report")
      );
    case "chance":
      return r.source.op === "chance.report";
    case "range":
      return r.measure === "share" || r.measure === "input";
    case "contributions":
      return r.measure === "contribution";
  }
}
function targetFor(
  p: Position,
  kind: CardKind,
  rows: Reading[],
): Target | undefined {
  if (!p.identity) return;
  const people = [
    ...new Set(rows.map((r) => r.subject).filter((v) => v !== "范围")),
  ];
  const panel =
    kind === "range" && rows.every((r) => r.source.op === "range.lineage")
      ? "lineage"
      : kind === "chance"
        ? "report"
        : kind === "contributions"
          ? "ev"
          : kind === "range" || kind === "equity"
            ? "ranges"
            : "strategy";
  if (
    (panel === "report" && p.identity.kind !== "chance") ||
    (panel === "ranges" &&
      (p.actor !== p.focus.seat || p.policy.eq === "none")) ||
    (panel === "ev" && p.board.length < 4) ||
    (panel === "strategy" && p.identity.kind !== "decision")
  )
    return;
  // A range distribution is an inline projection. Opening Ranges is only
  // navigation to its source, never an assurance of the same curve there.
  const individual =
    panel === "strategy" || panel === "ev" || panel === "lineage";
  if (individual && people.length > 1) return;
  const combo =
    individual && people[0] && geometry(people[0], p.board)
      ? people[0]
      : undefined;
  const hand =
    individual && people[0] && handClass.safeParse(people[0]).success
      ? people[0]
      : undefined;
  if (hand && panel !== "strategy" && panel !== "lineage") return;
  const { studyId, path, seat } = p.focus;
  return operations["view.show"].safeParse({
    studyId,
    path,
    ...(panel === "report" ? {} : { seat }),
    panel,
    ...(combo ? { combo } : {}),
    ...(hand ? { hand } : {}),
  }).data;
}
function matchesTarget(raw: unknown, target: Target | undefined) {
  if (raw === undefined) return true;
  if (!target || !raw || typeof raw !== "object" || Array.isArray(raw))
    return false;
  const parsed = operations["view.show"].safeParse({ ...target, ...raw }).data;
  return !!parsed && same(parsed, target);
}

export function cardOptions(
  data: Analysis,
  rows: Reading[],
  p: Position,
  question: string,
  layout?: "inline" | "text",
): CardOption[] {
  if (layout ? layout === "text" : noChart(question)) return [];
  const byId = new Map(rows.map((r) => [r.id, r]));
  const options: CardOption[] = [];
  const add = (kind: CardKind, items: Reading[], hint?: unknown) => {
    if (!items.length || items.length > 64 || options.length >= 8) return;
    const target = targetFor(p, kind, items);
    if (
      !matchesTarget(hint, target) ||
      options.some(
        (o) =>
          o.kind === kind &&
          same(
            o.rows.map((r) => r.id),
            items.map((r) => r.id),
          ),
      )
    )
      return;
    options.push({ kind, rows: items, target });
  };
  for (const d of data.displays) {
    const name = key(d.kind);
    const items = d.factIds
      .map((id) => byId.get(id))
      .filter((r): r is Reading => !!r);
    if (
      !items.length ||
      items.length !== d.factIds.length ||
      new Set(d.factIds).size !== items.length
    )
      continue;
    for (const kind of Object.keys(kinds) as CardKind[]) {
      if (
        !kinds[kind].includes(name) &&
        !(name === "strategy" && kind === "action-ev")
      )
        continue;
      add(
        kind,
        items.filter((r) => accepts(kind, r)),
        d.target,
      );
    }
  }
  // When the reader did not nominate a layout, project checked scalar rows.
  // An explicitly supplied but invalid display never triggers this fallback.
  if (!data.displays.length)
    for (const kind of Object.keys(kinds) as CardKind[]) {
      add(
        kind,
        rows.filter((r) => accepts(kind, r)),
      );
    }
  return options;
}

type Binding = {
  p: Position;
  turn?: string;
  cards: CardOption[];
  snapshot: LessonSnapshot;
};
const saved = new WeakMap<Lesson, Binding>();
function freeze<T>(value: T): T {
  if (value && typeof value === "object") {
    for (const v of Object.values(value)) freeze(v);
    Object.freeze(value);
  }
  return value;
}

// Only the composer calls this. Capture a detached projection before returning
// to the host. A serialized Lesson alone is deliberately not a navigation key.
export function saveLesson(
  lesson: Lesson,
  p: Position,
  turn: unknown,
  rows: Reading[],
  cards: CardOption[],
) {
  const refs = new Map<string, LessonRow>();
  for (const id of lesson.factIds) {
    const r = rows.find((row) => row.id === id);
    if (!r) continue;
    refs.set(id, {
      reference: refs.size + 1,
      label: r.label,
      display: r.display,
      raw: r.raw,
      value: r.value,
      unit: r.unit,
      operation: r.source.op,
      percentile: r.percentile,
    });
  }
  const canNavigate =
    z.uuid().safeParse(turn).success && z.uuid().safeParse(p.revision).success;
  const snapshot: LessonSnapshot = {
    board: p.board,
    seat: p.focus.seat,
    path: p.focus.path,
    combo: p.focus.combo,
    references: [...refs.values()],
    cards: cards.map((c) => ({
      kind: c.kind,
      canOpen: canNavigate && !!c.target,
      rows: c.rows.map((r) => refs.get(r.id)!),
    })),
  };
  saved.set(
    lesson,
    freeze(
      structuredClone({
        p,
        turn: z.uuid().safeParse(turn).data,
        cards,
        snapshot,
      }),
    ),
  );
  return freeze(lesson);
}
export function lessonSnapshot(lesson: Lesson) {
  return saved.get(lesson)?.snapshot;
}

function supports(v: Visual, r: Reading, p: Position) {
  if (r.source.op==="action.response"||r.measure==="reach")return false;
  if (
    v.kind === "preview" ||
    v.studyId !== p.focus.studyId ||
    !same(v.path, p.focus.path) ||
    !same(v.board, p.board)
  )
    return false;
  const equal = (n: unknown) =>
    typeof n === "number" && Math.abs(n - r.value) < 1e-10;
  if (v.kind === "chance") {
    if (r.source.op !== "chance.report") return false;
    const deal = v.cards.find((d) => d.card === r.subject);
    return (
      !!deal &&
      equal(
        r.measure === "deal"
          ? deal.probability
          : r.measure === "equity"
            ? deal.eq?.[p.focus.seat]
            : deal.ev?.[p.focus.seat],
      )
    );
  }
  if (v.seat !== p.focus.seat) return false;
  if (v.kind === "range")
    return r.measure === "share" && equal(v.classes[r.subject]?.share);
  if (!same(v.actions, p.actions) || (p.pot !== undefined && v.potBb !== p.pot))
    return false;
  const i = v.actions.indexOf(r.action ?? "");
  if (r.subject === "范围")
    return r.measure === "frequency" && equal(v.frequencies?.[i]);
  if (!v.combo || comboKey(v.combo) !== comboKey(r.subject)) return false;
  switch (r.measure) {
    case "frequency":
      return equal(v.strategy?.[i]);
    case "actionEv":
      return equal(v.actionEv?.[i]);
    case "ev":
      return equal(v.ev);
    case "contribution":
      return !!(v.contributions?.parts ?? v.parts)?.some(
        (part) =>
          part.action === i &&
          part.outcome.toLowerCase() === r.outcome &&
          equal(part.ev),
      );
    default:
      return false;
  }
}
function compatibleVisual(v: Visual, p: Position) {
  if (v.kind === "preview") return false;
  if (v.kind === "chance")
    return (
      new Set(v.cards.map((d) => d.card)).size === v.cards.length &&
      v.cards.every((d) => !p.board.includes(d.card))
    );
  if (
    v.contributions &&
    (!matchesSheet(v.contributions, v, p.board) ||
      !same(v.contributions.actions, p.actions))
  )
    return false;
  if (v.kind !== "strategy") return true;
  if (v.combo && !geometry(v.combo, p.board)) return false;
  if (p.rates && v.frequencies && !same(v.frequencies, p.rates)) return false;
  if (v.combo && comboKey(v.combo) === comboKey(p.focus.combo)) {
    for (const k of ["strategy", "actionEv", "ev", "eq"] as const) {
      if (p.selected[k] != null && v[k] != null && !same(p.selected[k], v[k]))
        return false;
    }
  }
  return true;
}
// Project only the validated rows which the existing registry could not draw.
// Keep the original turn, receipt and revision. A JSON copy of the public
// lesson cannot acquire a binding in saved.
function inlineEvidence(
  binding: Binding,
  trace: ResearchTrace,
  covered: Set<CardOption>,
  guided = false,
) {
  const cards = binding.cards.filter((c) => !covered.has(c));
  if (!cards.length) return;
  const { p, turn, snapshot } = binding;
  const rows = new Map<number, unknown>();
  const projected = cards.map((c) => {
    const card = snapshot.cards[binding.cards.indexOf(c)];
    return {
      kind: c.kind,
      references: card.rows.map((r, i) => {
        rows.set(r.reference, {
          reference: r.reference,
          label: r.label,
          unit: r.unit,
          raw: r.raw,
          percentile: r.percentile,
          operation: r.operation,
          receipt: c.rows[i].source.ref,
          ...(guided && c.rows[i].detail ? { detail:c.rows[i].detail } : {}),
        });
        return r.reference;
      }),
    };
  });
  const v = researchLesson.safeParse({
    ...(guided ? {layout:"guided"} : {}),
    turn,
    revision: p.revision,
    focus: p.focus,
    board: p.board,
    rows: [...rows.values()].sort(
      (a, b) => (a as LessonRow).reference - (b as LessonRow).reference,
    ),
    cards: projected,
  }).data;
  return v && validLesson(v, trace) ? v : undefined;
}

type Registry = ReturnType<typeof presentationRegistry>;
// Keep the original Visual instances through compile. WeakMap bindings prove
// which trace event produced them. Return only the chosen, detached subset to
// prevent the application's generic overflow tray showing unrelated evidence.
export function compileLessonPresentation(
  lesson: Lesson,
  registry: Registry,
  trace: ResearchTrace,
  visuals: Visual[],
  guided = false,
) {
  const binding = saved.get(lesson);
  const none = {
    visuals: [] as Visual[],
    presentation: undefined,
    lesson: undefined as ResearchLesson | undefined,
  };
  if (
    !binding ||
    binding.turn !== trace.turn ||
    !researchTrace.safeParse(trace).success
  )
    return none;
  const { p, cards } = binding;
  const blocks: PresentationPlan["blocks"] = [],
    selected: Visual[] = [];
  const covered = new Set<CardOption>();
  for (const card of cards) {
    const view =
      card.kind === "frequency"
        ? "frequency"
        : card.kind === "action-ev"
          ? "ev"
          : "full";
    for (const v of visuals) {
      const offer = registry.offer(v);
      if (
        !offer?.views.includes(view) ||
        !visual.safeParse(v).success ||
        !compatibleVisual(v, p) ||
        !card.rows.every((r) => supports(v, r, p))
      )
        continue;
      const event = trace.events.find((e) => "e" + e.seq === offer.ref);
      if (
        !event ||
        card.rows.some(
          (r) =>
            r.source.ref &&
            r.source.ref !== offer.ref &&
            r.source.ref !== event.receiptSha256,
        )
      )
        continue;
      if (
        v.kind === "strategy" &&
        ((p.policy.ev === "none" &&
          (v.ev != null ||
            v.actionEv?.some((x) => x != null) ||
            v.seatEv != null ||
            v.parts ||
            v.contributions)) ||
          (p.policy.eq === "none" && v.eq != null))
      )
        continue;
      if (
        v.kind === "chance" &&
        v.cards.some(
          (d) =>
            (p.policy.ev === "none" && d.ev?.some((x) => x != null)) ||
            (p.policy.eq === "none" && d.eq?.some((x) => x != null)),
        )
      )
        continue;
      if (
        v.kind === "range" &&
        ((p.policy.ev === "none" && v.contributions) ||
          Object.values(v.classes).some(
            (c) =>
              (p.policy.ev === "none" && c.ev != null) ||
              (p.policy.eq === "none" && c.eq != null),
          ))
      )
        continue;
      covered.add(card);
      if (!selected.includes(v)) selected.push(v);
      if (
        !blocks.some(
          (b) =>
            b.kind === "evidence" && b.ref === offer.ref && b.view === view,
        )
      )
        blocks.push({ kind: "evidence", view, ref: offer.ref });
      break;
    }
  }
  const presentation = blocks.length
    ? registry.compile({ version: 1, blocks }, trace, selected)
    : undefined;
  const lessonCards = inlineEvidence(
    binding,
    trace,
    presentation && !guided ? covered : new Set(),
    guided,
  );
  return presentation
    ? structuredClone({
        visuals: selected,
        presentation: { ...presentation, origin: "application" as const },
        lesson: lessonCards,
      })
    : { ...none, lesson: lessonCards };
}

// Never invoked by a model response. B6 still checks authorization, current
// scope, budget and value policy at execution and performs real view.show.
export function openingRequest(
  lesson: Lesson,
  index: number,
  explicit: boolean,
  current: boolean,
) {
  const b = saved.get(lesson),
    target = b?.cards[index]?.target;
  if (!explicit || !current || !b?.turn || !b.p.identity || !target) return;
  const { panel, combo, hand } = target;
  const proof = presentationTarget.safeParse({
    identity: b.p.identity,
    panel,
    ...(combo ? { combo } : {}),
    ...(hand ? { hand } : {}),
  }).data;
  const revision = z.uuid().safeParse(b.p.revision).data;
  if (!proof || !revision) return;
  return {
    turn: b.turn,
    revision,
    proof,
    input: operations["view.show"].parse(target),
  };
}
type Request = NonNullable<ReturnType<typeof openingRequest>>;
export function openingStatus(
  request: Request,
  requestId: string,
  raw: unknown,
  readback: unknown,
  issuedRevision?: string,
): Opening {
  const ack = presentationAck.safeParse(raw).data;
  if (!ack) return "failed";
  if (
    ack.turn !== request.turn ||
    ack.requestId !== requestId ||
    !same(ack.target, request.proof)
  )
    return "stale";
  if (ack.status !== "rendered")
    return ack.status === "unavailable" ? "failed" : ack.status;
  const fresh = object(readback),
    focus = researchFocus.safeParse(fresh.focus).data;
  const identity =
    object(fresh.proof).identity ??
    fresh.harnessIdentity ??
    object(fresh.node).harnessIdentity;
  if (!focus || !identity || !z.uuid().safeParse(fresh.revision).success)
    return "failed";
  const node = object(fresh.node);
  const expected = request.proof.identity;
  for (const k of [
    "board",
    "actions",
    "path",
    "actor",
    "studyId",
    "gameId",
    "contextId",
  ] as const) {
    if (node[k] !== undefined && !same(node[k], expected[k])) return "stale";
  }
  const actualCombo =
    focus.combo && comboKey(focus.combo) === comboKey(request.proof.combo)
      ? request.proof.combo
      : focus.combo;
  // A workbench focus may include the selected matrix class as well as
  // its physical combo. The proof carries only the most specific target.
  // Check the class before projecting, never drop a conflicting selection.
  if (actualCombo && focus.hand && focus.hand !== comboHand(actualCombo))
    return "stale";
  const checked = presentationTarget.safeParse({
    identity,
    panel: focus.panel,
    ...(actualCombo ? { combo: actualCombo } : {}),
    ...(!actualCombo && focus.hand ? { hand: focus.hand } : {}),
  }).data;
  if (
    // The embedded runtime publishes the rendered revision after its
    // authenticated reread. A detached caller must instead prove the issue
    // revision in its ACK. Never accept either revision interchangeably.
    (issuedRevision === undefined
      ? ack.viewRevision !== request.revision
      : issuedRevision !== request.revision ||
        ack.viewRevision !== fresh.revision) ||
    fresh.revision === request.revision ||
    focus.studyId !== request.input.studyId ||
    !same(focus.path, request.input.path) ||
    focus.seat !== request.proof.identity.seat ||
    !same(checked, ack.actual)
  )
    return "stale";
  return "rendered";
}
export { cardLabels };
