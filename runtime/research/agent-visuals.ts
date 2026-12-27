import { z } from "zod";
import {contributionSheet} from "../../contracts/research-contributions.ts";
import { createHash } from "node:crypto";
import {
  visual,
  type Visual,
  type CardSelection,
} from "../../contracts/research-agent.ts";
import {
  operations,
  type ResearchOperation,
} from "../../contracts/research.ts";

const sha = z.string().regex(/^[0-9a-f]{64}$/);
const provenance = z.object({
  gameId: sha,
  scope: z.literal("complete-subtree"),
  mode: z.enum(["equilibrium", "response"]),
  weighting: z.literal("compatible-joint-reach"),
  reachBasis: z.literal("study-root"),
  units: z.object({
    amount: z.literal("cbb"),
    ev: z.literal("display-bb"),
    frequency: z.literal("fraction"),
  }),
  source: z.object({
    referenceStudyId: sha,
    referenceRoot: z.array(z.union([z.string(), z.number()])),
    referencePath: z.array(z.union([z.string(), z.number()])),
    referencePolicy: z.string(),
    referenceEncoding: z.string(),
    inputSha256: sha,
    manifestSha256: sha,
  }),
});
function commonWindow(raw: unknown) {
  const p = provenance.safeParse(raw);
  return p.success
    ? createHash("sha256").update(JSON.stringify(p.data)).digest("hex")
    : undefined;
}
const aggregateTarget = z.object({
  path: z.array(z.union([z.string(), z.number()])),
  kind: z.literal("aggregate"),
  action: z.string(),
  target: z.number().min(0).max(1),
  achieved: z.number().min(0).max(1),
});
function matchingLockTarget(
  raw: unknown,
  path: (string | number)[],
  actions: string[],
  frequencies: number[] | null,
) {
  const quality = z
    .object({
      metricFacts: z.object({
        quality: z.object({
          lock: z.object({ targets: z.array(z.unknown()) }),
        }),
      }),
    })
    .safeParse(raw);
  if (!quality.success || !frequencies) return;
  const matches = quality.data.metricFacts.quality.lock.targets.flatMap((x) => {
    const p = aggregateTarget.safeParse(x);
    if (!p.success || JSON.stringify(p.data.path) !== JSON.stringify(path))
      return [];
    const i = actions.indexOf(p.data.action);
    if (
      i < 0 ||
      Math.abs((frequencies[i] ?? Infinity) - p.data.achieved) > 1e-7
    )
      return [];
    const { action, target, achieved } = p.data;
    return [{ action, target, achieved }];
  });
  return matches.length === 1 ? matches[0] : undefined;
}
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
    ev: z.array(z.number().nullable()).length(2).optional(),
    reportCapabilities:z.object({contributions:z.boolean()}).optional(),
  }),
  seat: z.number().optional(),
  combo: z.string().optional(),
  jointMass: z.number().optional(),
  strategy: z.number().array().nullable().optional(),
  actionEv: z.number().nullable().array().nullable().optional(),
  ev: z.number().nullable().optional(),
  eq: z.number().nullable().optional(),
  result: z.object({ cards: z.unknown().optional(), coverage:z.string().optional() }).optional(),
  classes: z.unknown().optional(),
  contributions:contributionSheet.optional(),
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
      if(old.kind==="range"&&old.contributions&&v.kind==="range"&&!v.contributions)return;
      if (
        old.kind === "strategy" &&
        (old.parts||old.contributions) &&
        v.kind === "strategy" &&
        !v.parts && !v.contributions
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
    const rawNode =
      op === "node.inspect"
        ? data
        : z.object({ node: z.unknown() }).safeParse(data).data?.node;
    const comparisonWindow = commonWindow(rawNode);
    const base = { studyId, path, board };
    if (op === "chance.report")
      add({ ...base, kind: "chance", cards: result?.cards,
        ...(result?.coverage==="physical-deals"?{coverage:result.coverage}:{}) });
    if (op === "range.report")
      add({
        ...base,
        kind: "range",
        seat,
        classes,
        contributions:parsed.data.contributions,
        matrixAvailable:
          actor !== null && (seat === 0 || seat === 1) &&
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
        comparisonWindow,
        seatEv: node.ev?.[actor],
        lockTarget: matchingLockTarget(rawNode, path, actions, frequencies),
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
      const sheet=contributionSheet.safeParse(parts).data;
      add({
        ...base,
        kind: "strategy",
        seat,
        combo,
        contributionsAvailable:node.reportCapabilities?.contributions,
        potBb,
        actions,
        frequencies,
        strategy,
        actionEv,
        ev:ev??sheet?.nodeEv??null,
        eq: eq ?? null,
        contributions:sheet,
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
