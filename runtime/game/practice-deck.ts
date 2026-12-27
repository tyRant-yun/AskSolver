import { randomInt, randomUUID } from "node:crypto";
import { hash } from "../store.ts";
import {
  actionLabel,
  actionPrice,
  assessPractice,
  type PracticeReview,
} from "../../src/modules/play/practice-evidence.ts";
import {
  drillQuestionSchema,
  type DrillQuestion,
  type DrillResult,
  type DrillAnswer,
  type DrillKind,
} from "../../src/modules/play/practice-drills.ts";
import type { GameAction } from "../../src/modules/play/domain.ts";
import {
  makeExercise,
  markExercise,
  markFrequency,
} from "./practice-exercises.ts";

export type Ref = { handId: string; decision: number };
export type ReviewAt = (ref: Ref) => Promise<PracticeReview>;
export type Card = {
  q: DrillQuestion;
  key: string;
  ref?: Ref;
  identity?: string;
};

export function arithmetic(kind: DrillKind, level: number): Card {
  const q = makeExercise(kind, level);
  return { q, key: q.id };
}
const identity = (r: PracticeReview) =>
  hash([
    r.study,
    r.rootHash,
    r.path,
    r.indexPath,
    r.combo,
    r.board,
    r.seat,
    r.prefix,
    r.stacksCbb,
    r.betsCbb,
    r.potCbb,
    r.actions,
    r.quality,
  ]);
function usable(r: PracticeReview, ref: Ref) {
  return (
    r.coverage === "exact" &&
    !!r.study &&
    r.handId === ref.handId &&
    r.decision === ref.decision &&
    r.seat === r.hero &&
    r.verdict !== "unrated" &&
    !r.guided &&
    !r.experiment &&
    r.actions.length > 1
  );
}
export async function fromArchive(
  load: ReviewAt,
  ref: Ref,
  frequency: boolean,
  level: number,
  previous?: Card,
): Promise<Card> {
  const r = await load(ref);
  if (!usable(r, ref) || (previous && identity(r) !== previous.identity))
    throw Error("原档或评分条件已变，恢复原研究后再试");
  const menu = r.actions.map((a) => a.label);
  const target = frequency
    ? (previous?.q.target ?? menu[randomInt(menu.length)])
    : undefined;
  const q = drillQuestionSchema.parse({
    version: "practice-drill/1",
    id: randomUUID(),
    source: "archive",
    kind: frequency ? "frequency" : "choice",
    board: r.board,
    hero: r.combo,
    seat: r.hero,
    stacksCbb: r.stacksCbb,
    betsCbb: r.betsCbb,
    potCbb: r.potCbb,
    callCbb: r.actual.callCbb,
    history: r.prefix.map((a) => ({
      actor: a.actor,
      label: actionLabel(a),
      street: a.street,
    })),
    level,
    menu,
    ...(target ? { target, tolerancePct: [5, 3, 1][level - 1] } : {}),
  });
  return {
    q,
    ref,
    identity: identity(r),
    key: [ref.handId, ref.decision, target ?? "choice"].join("/"),
  };
}
export async function repeatCard(load: ReviewAt, prev: Card) {
  if (prev.ref)
    return fromArchive(
      load,
      prev.ref,
      prev.q.kind === "frequency",
      prev.q.level,
      prev,
    );
  return {
    ...prev,
    q: drillQuestionSchema.parse({ ...prev.q, id: randomUUID() }),
  };
}

function chosen(r: PracticeReview, label: string) {
  const actor = r.seat;
  const move: GameAction =
    label === "check" || label === "call" || label === "fold"
      ? { actor, kind: label }
      : { actor, kind: "raise", amount: Number(label.split(":")[1]) };
  const actual = actionPrice(
    {
      bets: r.betsCbb,
      stacks: r.stacksCbb,
      pot: r.potCbb,
      street: r.actual.street,
    },
    move,
  );
  if (actionLabel(actual) !== label) throw Error("行动金额无法核对");
  const selectedIndex = r.actions.findIndex((a) => a.label === label);
  // Assess the submitted action in the verified original node, never the prior answer.
  const { lossBb: _, gapBb: _g, reason: _r, verdict: _v, ...evidence } = r;
  return assessPractice({ ...evidence, actual, selectedIndex });
}
export async function markCard(
  load: ReviewAt,
  card: Card,
  answer: DrillAnswer,
): Promise<Omit<DrillResult, "id" | "nextDue">> {
  const { q, ref } = card;
  if (!ref) return markExercise(q, answer);
  if (
    q.target
      ? !("percent" in answer)
      : !("choice" in answer) || !q.menu?.includes(answer.choice)
  )
    throw Error("答案和当前题目不匹配");
  const r = await load(ref);
  if (!usable(r, ref) || identity(r) !== card.identity)
    return { correct: null, reason: "missing", reference: ref };
  const common = { reference: ref, policy: r.actions };
  if (q.target) {
    const value = r.actions.find((a) => a.label === q.target);
    if (!value) throw Error("参考行动已变更");
    return {
      ...common,
      ...markFrequency(answer, value.frequency * 100, q.tolerancePct!, true),
    };
  }
  if (!("choice" in answer)) throw Error("请选择当前行动");
  const { verdict, gapBb } = chosen(r, answer.choice);
  const correct =
    verdict === "best" || verdict === "close"
      ? true
      : verdict === "loss"
        ? false
        : null;
  return { ...common, correct, reason: verdict, gapBb };
}
