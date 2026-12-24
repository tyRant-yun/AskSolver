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
  const lines = ["早期研究目标 " + older[0].question.slice(0, 320)];
  for (const [index, t] of older.entries()) {
    const ids = [
      ...new Set(t.context.match(/[a-f0-9]{64}|[a-f0-9-]{36}/gi) ?? []),
    ].slice(0, 3);
    const line =
      "第" +
      (index + 1) +
      "轮 " +
      t.question.slice(0, 150) +
      " / " +
      t.answer.slice(0, 160) +
      " " +
      ids.join(" ");
    lines.push(line);
    while (lines.join("\n").length > 5100) lines.splice(1, 1);
  }
  return lines.join("\n");
}
