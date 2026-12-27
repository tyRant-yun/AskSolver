import { z } from "zod";
import {
  studyDigest,
  studyMeta,
  studyNode,
} from "../../contracts/solver/offline-study.ts";
import { operations, type ResearchReply } from "../../contracts/research.ts";
import type { askAgent } from "../../contracts/research-agent.ts";
import { bindEvidence } from "./evidence.ts";
import { valuePolicy } from "./coach-value-policy.ts";
import { requestedNumeric } from "./numeric-coach.ts";

type Question = z.infer<typeof askAgent>;
export type ComparisonRead = (
  name: "study.list" | "node.compare",
  input: unknown,
) => Promise<ResearchReply>;
const source = studyMeta.shape.provenance.pick({
  referenceStudyId: true,
  referenceRoot: true,
  referencePolicy: true,
  referenceEncoding: true,
  referencePath: true,
  prefix: true,
});
const lock = studyMeta.shape.nodeLock.unwrap();
const nodeIdentity = z.object({
  studyId: studyDigest,
  source,
  quality: lock,
  units: studyMeta.shape.units,
});
const catalog = z.object({
  total: z.number().int().nonnegative(),
  entries: z
    .array(
      z.object({
        studyId: studyDigest,
        gameId: studyDigest,
        board: z.array(z.string()),
        referenceStudyId: studyDigest.optional(),
        title: z.string().max(180),
      }),
    )
    .max(100),
});
const compared = z.object({
  before: z.unknown(),
  after: z.unknown(),
  weighting: z.literal("each-policy-own-reach"),
  delta: z.object({
    ev: z.array(z.number().nullable()).length(2),
    eq: z.array(z.number().nullable()).length(2),
    frequencyPp: z.array(z.number().nullable()).nullable(),
  }),
});
const equal = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
const deltas = (question: string) => [
  ...new Set(
    [...question.matchAll(/([+-]?\d+(?:\.\d+)?)\s*(?:pp\b|个百分点)/giu)].map(
      (m) => Number(m[1]),
    ),
  ),
];

// Deliberately narrow: a natural-language comparison of two named/related
// studies, not a comparison of two hands or actions inside one study.
export function comparisonIntent(q: Question) {
  if (!q.focus || q.focus.path.length || q.resultJobId || q.selection)
    return false;
  const text = q.question;
  if (
    /(?:只|仅)(?:看|读|分析)当前|(?:不要|不必|无需|不用|别).{0,14}(?:其他|另一个|另一份|对照研究)|(?:only|just)\s+(?:(?:use|read|analy[sz]e|look at)\s+)?(?:the\s+)?current\s+(?:stud(?:y|ies)|archive)|(?:do not|don't).{0,20}(?:other|another)\s+(?:stud(?:y|ies)|archive)/iu.test(
      text,
    )
  )
    return false;
  return (
    /比较|对比|对照|compare|contrast/iu.test(text) &&
    /研究|实验|归档|stud(?:y|ies)|experiment|archive/iu.test(text) &&
    (/两份|两组|两个研究|另一|其他|原档|派生|基线|对照组|control|baseline|derived|another|two|other/iu.test(
      text,
    ) ||
      deltas(text).length >= 2)
  );
}
function parsedNode(raw: unknown) {
  const n = studyNode.safeParse(raw),
    id = nodeIdentity.safeParse(raw);
  if (!n.success || !id.success) return undefined;
  return { ...n.data, ...id.data };
}
function sameLineage(
  a: NonNullable<ReturnType<typeof parsedNode>>,
  b: NonNullable<ReturnType<typeof parsedNode>>,
) {
  return (
    !!a.source.referenceStudyId &&
    !!a.source.referenceRoot &&
    !!a.source.referencePolicy &&
    !!a.source.referenceEncoding &&
    a.source.referenceStudyId === b.source.referenceStudyId &&
    equal(a.source.referenceRoot, b.source.referenceRoot) &&
    a.source.referencePolicy === b.source.referencePolicy &&
    a.source.referenceEncoding === b.source.referenceEncoding &&
    equal(a.source.referencePath, b.source.referencePath) &&
    equal(a.source.prefix, b.source.prefix) &&
    a.gameId === b.gameId &&
    equal(a.board, b.board) &&
    a.quality.mode === b.quality.mode &&
    equal(a.units, b.units)
  );
}
function matchedTarget(
  a: NonNullable<ReturnType<typeof parsedNode>>,
  b: NonNullable<ReturnType<typeof parsedNode>>,
) {
  if (a.quality.targets.length !== 1 || b.quality.targets.length !== 1)
    return undefined;
  const x = a.quality.targets[0],
    y = b.quality.targets[0];
  if (
    x.kind !== "aggregate" ||
    y.kind !== x.kind ||
    !x.path.length ||
    !equal(x.path, y.path) ||
    x.action !== y.action ||
    Math.abs(x.reference - y.reference) > 1e-9
  )
    return undefined;
  return { x, y };
}
function validComparison(
  raw: unknown,
  input: z.infer<(typeof operations)["node.compare"]>,
) {
  const v = compared.safeParse(raw);
  if (!v.success) return undefined;
  try {
    bindEvidence("node.compare", input, raw);
  } catch {
    return undefined;
  }
  const a = parsedNode(v.data.before),
    b = parsedNode(v.data.after);
  if (
    !a ||
    !b ||
    !sameLineage(a, b) ||
    !equal(a.path, input.path) ||
    !equal(b.path, input.otherPath) ||
    a.kind !== "decision" ||
    b.kind !== "decision" ||
    a.actor !== b.actor ||
    a.potBb !== b.potBb ||
    !equal(a.actions, b.actions)
  )
    return undefined;
  const difference = (x: (number | null)[], y: (number | null)[], scale = 1) =>
    x.map((v, i) => (v === null || y[i] === null ? null : (y[i]! - v) * scale));
  const matches = (x: (number | null)[], y: (number | null)[]) =>
    x.length === y.length &&
    x.every((v, i) =>
      v === null ? y[i] === null : y[i] !== null && Math.abs(v - y[i]!) <= 1e-9,
    );
  if (
    !matches(difference(a.ev, b.ev), v.data.delta.ev) ||
    !matches(difference(a.eq, b.eq), v.data.delta.eq)
  )
    return undefined;
  if (a.frequencies && b.frequencies) {
    if (
      !v.data.delta.frequencyPp ||
      !matches(
        difference(a.frequencies, b.frequencies, 100),
        v.data.delta.frequencyPp,
      )
    )
      return undefined;
  } else if (v.data.delta.frequencyPp !== null) return undefined;
  return { a, b, data: raw };
}

/** Only three bounded read-only calls; any ambiguity falls back to normal tools. */
export async function prefetchStudyComparison(
  q: Question,
  evidence: unknown,
  read: ComparisonRead,
) {
  if (!comparisonIntent(q)) return undefined;
  try {
    bindEvidence("view.current", {}, evidence);
  } catch {
    return undefined;
  }
  const current = z
    .object({
      focus: z.object({
        studyId: studyDigest,
        path: z.array(z.unknown()),
        seat: z.number(),
        combo: z.string().optional(),
        panel: z.string(),
      }),
      node: z.unknown(),
    })
    .safeParse(evidence);
  if (
    !current.success ||
    !q.focus ||
    current.data.focus.studyId !== q.focus.studyId ||
    !equal(current.data.focus.path, q.focus.path) ||
    current.data.focus.seat !== q.focus.seat ||
    current.data.focus.panel !== q.focus.panel ||
    current.data.focus.combo?.match(/../g)?.sort().join("") !==
      q.focus.combo?.match(/../g)?.sort().join("")
  )
    return undefined;
  const active = parsedNode(current.data.node);
  if (
    !active ||
    active.studyId !== q.focus.studyId ||
    active.path.length ||
    !active.source.referenceStudyId ||
    !active.source.referenceRoot ||
    !active.source.referencePolicy ||
    active.quality.targets.length !== 1 ||
    active.quality.targets[0].kind !== "aggregate"
  )
    return undefined;
  let calls = 0;
  const query = async (name: Parameters<ComparisonRead>[0], input: unknown) => {
    if (++calls > 3) return undefined;
    try {
      const r = await read(name, input);
      return r.ok ? r.data : undefined;
    } catch {
      return undefined;
    }
  };
  const list = catalog.safeParse(
    await query("study.list", { offset: 0, limit: 100 }),
  );
  if (
    !list.success ||
    list.data.total !== list.data.entries.length ||
    new Set(list.data.entries.map((e) => e.studyId)).size !==
      list.data.entries.length
  )
    return undefined;
  const matches = list.data.entries.filter(
    (e) =>
      e.gameId === active.gameId &&
      equal(e.board, active.board) &&
      (!e.referenceStudyId ||
        e.referenceStudyId === active.source.referenceStudyId),
  );
  const ours = matches.find((e) => e.studyId === active.studyId),
    others = matches.filter((e) => e.studyId !== active.studyId);
  if (!ours || others.length !== 1) return undefined;
  const other = others[0];
  const rootInput = {
    // The public MCP operation deliberately evaluates by default. A coach
    // pre-read must opt in only for an explicit value comparison.
    includeValues: valuePolicy(q.question).ev.access === "on-demand" && requestedNumeric(q.question)?.metric === "ev",
    studyId: active.studyId,
    path: [],
    otherStudyId: other.studyId,
    otherPath: [],
  };
  const root = validComparison(
    await query("node.compare", rootInput),
    rootInput,
  );
  if (
    !root ||
    !sameLineage(active, root.a) ||
    !equal(active.quality, root.a.quality)
  )
    return undefined;
  const target = matchedTarget(root.a, root.b);
  if (!target) return undefined;
  // Explicit percentage-point numbers must describe the actual lock targets,
  // not guessed titles, relative percentages or a different experiment.
  const explicit = deltas(q.question),
    actual = [
      (target.x.target - target.x.reference) * 100,
      (target.y.target - target.y.reference) * 100,
    ];
  if (
    explicit.some((value) => !actual.some((d) => Math.abs(value - d) <= 1e-6))
  )
    return undefined;
  const targetInput = {
    ...rootInput,
    path: target.x.path,
    otherPath: target.y.path,
  };
  const at = validComparison(
    await query("node.compare", targetInput),
    targetInput,
  );
  if (
    !at ||
    !sameLineage(root.a, at.a) ||
    !sameLineage(root.b, at.b) ||
    !matchedTarget(at.a, at.b) ||
    !equal(root.a.quality, at.a.quality) ||
    !equal(root.b.quality, at.b.quality) ||
    !at.a.actions.includes(target.x.action) ||
    !at.b.actions.includes(target.y.action)
  )
    return undefined;
  return {
    kind: "related-study-read-bundle",
    current: { studyId: ours.studyId, title: ours.title },
    counterpart: { studyId: other.studyId, title: other.title },
    root: root.data,
    target: at.data,
    note: "Verified read-only comparisons for the same game, reference lineage, root and lock target. The current study is not necessarily the control. Check requested constraint and units; do not assume causal claims or repeat already sufficient reads. This bundle itself performs no solve. If the user separately requests computation, use the existing explicit proposal and confirmation flow. Query additional evidence when needed.",
  };
}
