import { z } from "zod";
import {
  visual,
  type Visual,
  type CardSelection,
} from "../../contracts/research-agent.ts";
import {
  operations,
  type ResearchOperation,
} from "../../contracts/research.ts";

const shape = z.object({
  node: z.object({
    studyId: z.string(),
    path: z.array(z.union([z.string(), z.number()])),
    board: z.string().array(),
    actor: z.number().nullable(),
    potBb: z.number(),
    actions: z.string().array(),
    frequencies: z.number().array().nullable(),
    absoluteReach: z.number(),
  }),
  seat: z.number().optional(),
  combo: z.string().optional(),
  jointMass: z.number().optional(),
  strategy: z.number().array().nullable().optional(),
  actionEv: z.number().nullable().array().nullable().optional(),
  ev: z.number().nullable().optional(),
  eq: z.number().nullable().optional(),
  result: z.object({ cards: z.unknown() }).optional(),
  classes: z.unknown().optional(),
});
const preview = z.object({
  board: z.string().array(),
  oop: z.unknown(),
  ip: z.unknown(),
});

// Whitelist a small projection of local receipts. Neither model text nor tool arguments supply chart data.
export function evidenceCards() {
  const items: Visual[] = [];
  function add(raw: unknown) {
    const parsed = visual.safeParse(raw);
    if (!parsed.success) return;
    const v = parsed.data;
    const key = (row: Visual) =>
      row.kind === "preview"
        ? JSON.stringify(row)
        : JSON.stringify([
            row.kind,
            row.studyId,
            row.path,
            "seat" in row ? row.seat : null,
            "combo" in row ? row.combo : null,
          ]);
    const i = items.findIndex((row) => key(row) === key(v));
    if (i >= 0) {
      const old = items[i];
      if (
        old.kind === "strategy" &&
        old.parts &&
        v.kind === "strategy" &&
        !v.parts
      )
        return;
      items.splice(i, 1);
    }
    items.push(v);
    if (items.length > 6) items.shift();
  }
  function collect(op: ResearchOperation, data: unknown, parts?: unknown) {
    if (op === "range.preview" || op === "solve.preview") {
      const p = preview.safeParse(
        op === "solve.preview"
          ? z.object({ summary: z.unknown() }).safeParse(data).data?.summary
          : data,
      );
      if (p.success)
        add({
          kind: "preview",
          board: p.data.board,
          sides: [p.data.oop, p.data.ip],
        });
      return;
    }
    const parsed = shape.safeParse(
      op === "node.inspect" ? { node: data } : data,
    );
    if (!parsed.success) return;
    const {
      node,
      classes,
      result,
      seat,
      combo,
      jointMass,
      strategy,
      actionEv,
      ev,
      eq,
    } = parsed.data;
    const {
      studyId,
      path,
      board,
      actor,
      potBb,
      actions,
      frequencies,
      absoluteReach,
    } = node;
    const base = { studyId, path, board };
    if (op === "chance.report")
      add({ ...base, kind: "chance", cards: result?.cards });
    if (op === "range.report")
      add({
        ...base,
        kind: "range",
        seat,
        classes,
        matrixAvailable:
          seat === actor &&
          absoluteReach > 0 &&
          !!frequencies &&
          actions.length > 0,
      });
    if (!absoluteReach || actor === null || !frequencies || !actions.length)
      return;
    if (op === "node.inspect")
      add({
        ...base,
        kind: "strategy",
        seat: actor,
        potBb,
        actions,
        frequencies,
        strategy: null,
        actionEv: null,
        ev: null,
        eq: null,
      });
    if (
      op === "combo.inspect" &&
      seat === actor &&
      jointMass &&
      strategy &&
      combo
    ) {
      add({
        ...base,
        kind: "strategy",
        seat,
        combo,
        potBb,
        actions,
        frequencies,
        strategy,
        actionEv,
        ev,
        eq: eq ?? null,
        parts: z.object({ parts: z.unknown() }).safeParse(parts).data?.parts,
      });
    }
  }
  return { items, collect };
}

const pair = (value?: string) => value?.match(/../g)?.sort().join("");
export function sameBoard(board: string[], prefix: string[]) {
  return (
    board.length >= prefix.length &&
    board.slice(0, 3).sort().join("") === prefix.slice(0, 3).sort().join("") &&
    prefix.slice(3).every((c, i) => board[i + 3] === c)
  );
}
export function selectionError(
  s: CardSelection,
  op: ResearchOperation,
  input: unknown,
) {
  const r = z
    .object({
      panel: z.string().optional(),
      seat: z.number().optional(),
      combo: z.string().optional(),
      board: z.string().array().optional(),
      hero: operations["range.preview"].shape.hero,
    })
    .parse(input);
  const target = r.hero ?? r;
  if (
    s.board &&
    r.board &&
    (r.board.length !== s.board.length || !sameBoard(r.board, s.board))
  )
    return "请使用用户本轮指定的公共牌，核对转河牌顺序。";
  if (
    s.combo &&
    target.combo &&
    (pair(s.combo) !== pair(target.combo) || s.seat !== target.seat)
  )
    return "查询与本轮指定的手牌或席位不符，请按 selection 核对。";
  if (
    s.combo &&
    (((op === "range.preview" || op === "solve.preview") && !r.hero) ||
      (op === "view.show" && r.panel !== "report" && !r.combo))
  )
    return "请同时传入指定的手牌和席位。";
}
