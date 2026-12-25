import { researchFocus } from "../../../contracts/research";
import { aiUi } from "../../i18n/ai-messages";
import { z } from "zod";
import { notebook, type Notebook } from "../../../contracts/research-notebook";
import {
  agentEndpoint,
  type AgentConfig,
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

// Deterministic, free of model calls. Retain the original research goal and
// high-value evidence pointers. Old answers are hints to re-check, not facts.
export function summarize(older: Exchange[]): string {
  if (!older.length) return "";
  // Notebook v1 already records the focus in application-owned context lines.
  // Keep initial and final locations separate: a tool may have moved the
  // workbench. A missing focus is not the root of a previously visited study.
  function pointer(t: Exchange, prefix: string) {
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
  function entry(t: Exchange, i: number) {
    const asked = pointer(t, "提问时");
    const last = pointer(t, "最后定位");
    const ended = last === undefined ? pointer(t, "结束位置") : last;
    const ids = [
      ...new Set(t.context.match(/[a-f0-9]{64}|[a-f0-9-]{36}/gi) ?? []),
    ]
      .filter((id) => id !== asked?.studyId && id !== ended?.studyId)
      .slice(0, 3);
    return JSON.stringify({
      turn: i + 1,
      question: t.question.slice(0, 150),
      asked,
      ...(ended !== undefined && JSON.stringify(asked) !== JSON.stringify(ended)
        ? { ended }
        : {}),
      ...(ids.length ? { refsToRecheck: ids } : {}),
      hint: t.answer.slice(0, 140),
    });
  }
  // Preserve the first exchange even under digest pressure; “the original
  // spot” should not resolve to the most recent study with a similar board.
  let first =
    "早期研究目标 " +
    older[0].question.slice(0, 320) +
    "\n" +
    entry(older[0], 0);
  const firstSpot = older.findIndex(
    (t) =>
      !!pointer(t, "提问时") ||
      !!pointer(t, "最后定位") ||
      !!pointer(t, "结束位置"),
  );
  if (firstSpot > 0) {
    const spot = entry(older[firstSpot], firstSpot);
    if (first.length + 1 + spot.length > 5100)
      first = "早期研究目标 " + older[0].question.slice(0, 320);
    first += "\n" + spot;
  }
  const tail: string[] = [];
  let size = first.length;
  for (let i = older.length - 1; i > 0; i--) {
    if (i === firstSpot) continue;
    const row = entry(older[i], i);
    if (size + 1 + row.length > 5100) break;
    tail.push(row);
    size += 1 + row.length;
  }
  return [first, ...tail.reverse()].join("\n");
}
