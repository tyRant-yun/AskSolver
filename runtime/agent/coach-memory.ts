import { recheckHint } from "../../contracts/research-recall.ts";
import { currentOnly } from "../../contracts/research-grant.ts";
import { z } from "zod";
import {
  cardSelection,
  type askAgent,
  type Exchange,
} from "../../contracts/research-agent.ts";
import { researchFocus, type ResearchFocus } from "../../contracts/research.ts";

type Question = z.infer<typeof askAgent>;
const olderEntry = z.object({
  turn: z.number().int().positive(),
  question: z.string().max(320),
  selection: cardSelection.optional(),
  asked: researchFocus.nullable().optional(),
  ended: researchFocus.nullable().optional(),
  recheck: recheckHint.optional(),
  refsToRecheck: z
    .array(z.union([z.uuid(), researchFocus.shape.studyId]))
    .max(3)
    .optional(),
});

function parsed<T>(value: string, schema: z.ZodType<T>): T | undefined {
  try {
    return schema.safeParse(JSON.parse(value)).data;
  } catch {
    // A truncated legacy line cannot establish a source.
    return undefined;
  }
}

export function studyPointers(context: string) {
  const lines = context.split("\n");
  const starts = (prefix: string) =>
    lines.filter((line) => line.startsWith(prefix));
  const selected = starts("明确选牌 ");
  const asked = starts("提问时 ");
  const ended = [...starts("最后定位 "), ...starts("结束位置 ")];
  const selection =
    selected.length === 1 && lines[0] === selected[0]
      ? parsed(selected[0].slice(5), cardSelection)
      : undefined;
  const read = (rows: string[]) =>
    rows.length === 1
      ? parsed(
          rows[0].slice(rows[0].indexOf(" ") + 1),
          researchFocus.nullable(),
        )
      : undefined;
  return {
    selection,
    asked: read(asked),
    ended: read(ended),
    invalid:
      (selected.length > 0 && !selection) ||
      (asked.length > 0 && read(asked) === undefined) ||
      (ended.length > 0 && read(ended) === undefined) ||
      asked.length > 1 ||
      ended.length > 1,
    typed: selected.length + asked.length + ended.length > 0,
  };
}

const hand = (value: string | undefined) =>
  value?.match(/../g)?.sort().join("");
export function sameCoachFocus(
  a: ResearchFocus | null,
  b: ResearchFocus | null,
) {
  if (!a || !b) return a === b;
  return (
    a.studyId === b.studyId &&
    a.seat === b.seat &&
    a.panel === b.panel &&
    a.hand === b.hand &&
    hand(a.combo) === hand(b.combo) &&
    JSON.stringify(a.path) === JSON.stringify(b.path)
  );
}

function excerpt(text: string, chars: number) {
  if (text.length <= chars) return text;
  return text.slice(0, chars).replace(/[\uD800-\uDBFF]$/, "") + "…";
}

// Filter before any planner, knowledge query, tool prefetch or provider
// projection can see the history. The notebook itself remains intact.
export function scopedQuestion(q: Question): Question {
  const grant = q.config.grant ?? currentOnly;
  if (grant.read === "library" && !q.resultJobId) return q;
  const focus = grant.read === "dialogue" ? null : q.focus;
  if (q.resultJobId) return { ...q, focus, history: [], digest: undefined, memory: undefined, selection: undefined };
  const allowed = (
    asked?: ResearchFocus | null,
    ended?: ResearchFocus | null,
  ) => {
    const positions = [asked, ended].filter((x) => x !== undefined);
    if (!focus) return positions.every((x) => x === null);
    return (
      positions.length > 0 &&
      positions.every((x) => x?.studyId === focus.studyId)
    );
  };
  // A switch breaks conversational adjacency even on return to the same
  // study. Keep earlier goals in the scoped digest, never as a direct reply.
  const boundary = q.history
    .map(({ context }) => {
      const p = studyPointers(context);
      return (
        !p.invalid &&
        allowed(p.asked, p.ended) &&
        (!p.typed ||
          !!p.selection ||
          p.asked !== undefined ||
          p.ended !== undefined)
      );
    })
    .lastIndexOf(false);
  const history = q.history.slice(boundary + 1);
  const entries = (q.digest ?? "").split("\n").flatMap((line) => {
    const v = parsed(line, olderEntry);
    if (
      !v ||
      !allowed(v.asked, v.ended) ||
      (v.asked === undefined && v.ended === undefined)
    )
      return [];
    const { refsToRecheck: _, ...entry } = v;
    return [entry];
  });
  const digest = entries.length
    ? [
        "早期研究目标 " + entries[0].question.replace(/[\r\n]/g, " "),
        ...entries.map((v) => JSON.stringify(v)),
      ]
        .join("\n")
        .split("\n")
        .reduce(
          (a, line) =>
            a.length + line.length + 1 > 5500 ? a : (a ? a + "\n" : "") + line,
          "",
        )
    : undefined;
  return { ...q, focus, history, digest };
}

// Notebook records stay intact. Only the outbound context is shortened.
// Retain goals and machine-parseable recheck pointers, not an old source's
// verdict, estimated EVs, free-form tool text, credentials or action tickets.
export function coachMemory(q: Question) {
  q = scopedQuestion(q);
  const history: Exchange[] = q.history.map((row, i) => {
    const { selection, asked, ended, invalid, typed } = studyPointers(
      row.context,
    );
    const legacy =
      !typed && !q.focus && !q.selection && !q.resultJobId && !q.digest;
    const matches =
      !!q.focus &&
      !!asked &&
      !!ended &&
      !invalid &&
      !q.resultJobId &&
      sameCoachFocus(asked, q.focus) &&
      sameCoachFocus(ended, q.focus) &&
      ((!selection && !q.selection) ||
        (selection &&
          (q.selection
            ? JSON.stringify(selection) === JSON.stringify(q.selection)
            : !selection.board &&
              selection.seat === q.focus.seat &&
              hand(selection.combo) === hand(q.focus.combo))));
    const context = legacy
      ? excerpt(row.context, 320)
      : [
          ...(selection ? ["明确选牌 " + JSON.stringify(selection)] : []),
          ...(asked !== undefined ? ["提问时 " + JSON.stringify(asked)] : []),
          ...(ended !== undefined ? ["最后定位 " + JSON.stringify(ended)] : []),
          ...(!matches ? ["旧问题仅用于定位，原结论不适用于当前研究。"] : []),
        ].join("\n");
    return {
      question: excerpt(
        row.question,
        i === 0 || i === q.history.length - 1 ? 600 : 240,
      ),
      context,
      answer:
        matches ||
        legacy ||
        (q.config.grant?.read === "dialogue" &&
          asked === null &&
          ended === null &&
          !invalid)
          ? excerpt(row.answer, i >= q.history.length - 2 ? 800 : 200)
          : "旧答已省略，须重新核验。",
    };
  });
  const digest =
    q.digest
      ?.split("\n")
      .flatMap((line, i) => {
        if (i === 0 && line.startsWith("早期研究目标 "))
          return [excerpt(line, 330)];
        // Strip legacy answer hints, even when the client uses a previous version.
        const record = parsed(line, olderEntry);
        return record ? [JSON.stringify(record)] : [];
      })
      .join("\n") || undefined;
  return {
    history,
    digest,
    quote:
      !!q.selection ||
      !!q.resultJobId ||
      !!q.digest ||
      q.history.some((row) => studyPointers(row.context).typed),
  };
}
