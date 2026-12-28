import { researchFocus } from "../../../contracts/research";
import { aiUi } from "../../i18n/ai-messages";
import { z } from "zod";
import { notebook, type Notebook } from "../../../contracts/research-notebook";
import {
  agentEndpoint,
  cardSelection,
  type AgentConfig,
  type CardSelection,
  type Exchange,
} from "../../../contracts/research-agent";
import { connectAnalysis } from "./client";

export function notebookScope(config: AgentConfig): string {
  try {
    return new URL(
      agentEndpoint({
        provider: config.provider,
        endpoint: config.endpoint,
        key: "unused",
        model: "unused",
      }),
    ).href;
  } catch {
    return "";
  }
}
async function request(scope: string, data?: Notebook) {
  const { token } = await connectAnalysis();
  const r = await fetch("/api/research/notebook", {
    method: "POST",
    mode: "same-origin",
    redirect: "error",
    signal: AbortSignal.timeout(15000),
    headers: {
      "x-riverline-session": token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ scope, data }),
    keepalive: false,
  });
  if (!r.ok) throw Error(aiUi("无法访问本机会话，请检查数据大小和桌面连接。"));
  const parsed = z
    .discriminatedUnion("ok", [
      z.object({ ok: z.literal(true), data: notebook }),
      z.object({ ok: z.literal(false), message: z.string() }),
    ])
    .safeParse(await r.json());
  if (!parsed.success) throw Error(aiUi("会话格式异常，原记录未覆盖。"));
  if (!parsed.data.ok) throw Error(parsed.data.message);
  return parsed.data.data;
}
export function readNotebook(scope: string) {
  return request(scope);
}
export function writeNotebook(scope: string, data: Notebook) {
  return request(scope, data);
}

const selectionPrefix = "明确选牌 ";
// Only inspect the leading application context field, never the user's
// question, model answer or a line appended after tool evidence. The current
// v1 notebook already has a separate selection field; this fallback is for
// old contexts whose leading field is the only retained copy.
export function legacySelection(context: string): CardSelection | undefined {
  const head = context.split("\n", 1)[0];
  if (!head.startsWith(selectionPrefix)) return;
  try {
    const parsed = cardSelection.safeParse(
      JSON.parse(head.slice(selectionPrefix.length)),
    );
    if (parsed.success) return parsed.data;
  } catch {
    /* A truncated or malformed attachment must not become a selected hand. */
  }
}
export function historyContext(
  context: string,
  selected?: CardSelection,
  action?: string,
): string {
  const parsed =
    selected === undefined
      ? legacySelection(context)
      : cardSelection.safeParse(selected).data;
  // Canonicalize once and place before optional status text and truncation.
  return [
    ...(parsed ? [selectionPrefix + JSON.stringify(parsed)] : []),
    ...(action
      ? ["作业状态 " + action.replace(/[\r\n]/g, " ").slice(0, 500)]
      : []),
    ...context.split("\n").filter((line) => !line.startsWith(selectionPrefix)),
  ]
    .join("\n")
    .slice(0, 3000);
}

// Deterministic, free of model calls. Retain the original research goal and
// high-value evidence pointers. An old answer never establishes new evidence.
type OlderExchange = Exchange & {
  recheck?: import("../../../contracts/research-recall").RecheckHint;
};
// Notebook v1 already records the focus in application-owned context lines.
// Keep initial and final locations separate: a tool may have moved the
// workbench. A missing focus is not the root of a previously visited study.
export function historyFocus(t: Exchange, prefix: string) {
  const line = t.context.split("\n").find((s) => s.startsWith(prefix + " "));
  if (!line) return;
  try {
    const raw = JSON.parse(line.slice(prefix.length + 1));
    if (raw === null) return null;
    const parsed = researchFocus.safeParse(raw);
    if (parsed.success) return parsed.data;
  } catch {
    /* Legacy or truncated pointer: never infer a replacement. */
  }
}
export function summarize(older: OlderExchange[]): string {
  if (!older.length) return "";
  function entry(t: OlderExchange, i: number, compact = false) {
    const asked = historyFocus(t, "提问时");
    const last = historyFocus(t, "最后定位");
    const ended = last === undefined ? historyFocus(t, "结束位置") : last;
    const ids = [
      ...new Set(t.context.match(/[a-f0-9]{64}|[a-f0-9-]{36}/gi) ?? []),
    ]
      .filter((id) => id !== asked?.studyId && id !== ended?.studyId)
      .slice(0, 3);
    return JSON.stringify({
      turn: i + 1,
      question: t.question.slice(0, compact ? 60 : 150),
      selection: legacySelection(t.context),
      asked,
      ...(!compact && t.recheck ? { recheck: t.recheck } : {}),
      ...(ended !== undefined && JSON.stringify(asked) !== JSON.stringify(ended)
        ? { ended }
        : {}),
      ...(!compact && ids.length ? { refsToRecheck: ids } : {}),
    });
  }
  // Preserve the first exchange even under digest pressure; “the original
  // spot” should not resolve to the most recent study with a similar board.
  const goal =
    "早期研究目标 " + older[0].question.slice(0, 320).replace(/[\r\n]/g, " ");
  const firstSpot = older.findIndex(
    (t) =>
      !!historyFocus(t, "提问时") ||
      !!historyFocus(t, "最后定位") ||
      !!historyFocus(t, "结束位置"),
  );
  const firstSelection = older.findIndex((t) => !!legacySelection(t.context));
  const anchored = new Set(
    [0, firstSpot, firstSelection].filter((i) => i >= 0),
  );
  const anchorRows = (compact: boolean) =>
    [...anchored].sort((a, b) => a - b).map((i) => entry(older[i], i, compact));
  let first = [goal, ...anchorRows(false)].join("\n");
  if (first.length > 5100) first = [goal, ...anchorRows(true)].join("\n");
  // Preserve the newest unresolved query when it fits, even after a long
  // stretch of unrelated elaboration. The indicator is historical only.
  const pending = older
    .map((t) => !!t.recheck?.pending.length)
    .lastIndexOf(true);
  if (pending >= 0 && !anchored.has(pending)) {
    const row = entry(older[pending], pending);
    if (first.length + 1 + row.length <= 5100) {
      first += "\n" + row;
      anchored.add(pending);
    }
  }
  const tail: string[] = [];
  let size = first.length;
  for (let i = older.length - 1; i > 0; i--) {
    if (anchored.has(i)) continue;
    const row = entry(older[i], i);
    if (size + 1 + row.length > 5100) break;
    tail.push(row);
    size += 1 + row.length;
  }
  return [first, ...tail.reverse()].join("\n");
}
