import { z } from "zod";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { hash } from "../store.ts";
import { agentEndpoint } from "../../contracts/research-agent.ts";
import { notebook, type Notebook } from "../../contracts/research-notebook.ts";

const query = z.strictObject({
  scope: z.string().max(512),
  data: notebook.optional(),
});
const file = z.strictObject({
  version: z.literal(1),
  body: notebook,
  digest: z.string(),
});
const cap = 12 * 1024 * 1024;
function fail(message: string) {
  return { ok: false, message };
}
function stripSecrets(text: string) {
  return text
    .replace(/\bsk-[a-zA-Z0-9_-]{12,}/g, "[密钥已移除]")
    .replace(/\bBearer +[A-Za-z0-9._~+\/=-]{10,}/gi, "[凭据已移除]");
}
export function notebooks(directory: string) {
  const home = join(directory, "research-conversations");
  return (raw: unknown) => {
    const parsed = query.safeParse(raw);
    if (!parsed.success) return fail("会话格式或长度不符，请检查记录。");
    let scope: string;
    try {
      scope = new URL(
        agentEndpoint({
          provider: "compatible",
          endpoint: parsed.data.scope,
          model: "scope",
          key: "unused",
        }),
      ).href;
    } catch {
      return fail("无效的模型服务地址。");
    }
    const path = join(home, hash(scope) + ".json");
    let current: Notebook = {
      revision: 0,
      useMemory: false,
      memory: "",
      chats: [],
    };
    try {
      if (existsSync(path)) {
        if (statSync(path).size > cap) throw Error();
        const saved = file.parse(JSON.parse(readFileSync(path, "utf8")));
        if (hash(saved.body) !== saved.digest) throw Error();
        current = saved.body;
      }
    } catch {
      return fail(
        "本机会话记录无法校验，已保留原文件。请检查备份或使用临时会话。",
      );
    }
    const next = parsed.data.data;
    if (!next) return { ok: true, data: current };
    if (next.revision !== current.revision)
      return fail("另一个窗口更新了会话，请重新加载后再保存。");
    if (new Set(next.chats.map((c) => c.id)).size !== next.chats.length)
      return fail("会话 ID 重复。");
    const tmp = path + "." + randomUUID() + ".tmp";
    try {
      const body = notebook.parse(
        JSON.parse(
          stripSecrets(
            JSON.stringify({ ...next, revision: current.revision + 1 }),
          ),
        ),
      );
      // The shipped 0.3.8 reader validates every v1 budget strictly. Even
      // providerStops: [] would make every chat in this scope unreadable.
      // Project only the detached disk copy, before hashing. Keep coverage,
      // providerFinishes, sources and the live turn's full diagnostics.
      for (const chat of body.chats) {
        for (const { trace } of chat.turns) {
          if (!trace?.budget) continue;
          delete trace.budget.providerStops;
          delete trace.budget.missingEvidence;
        }
      }
      const encoded = JSON.stringify({ version: 1, body, digest: hash(body) });
      if (Buffer.byteLength(encoded) > cap)
        return fail("本机会话已达 12 MiB，请清理不再需要的会话。");
      mkdirSync(home, { recursive: true });
      writeFileSync(tmp, encoded, { flag: "wx", mode: 0o600, flush: true });
      renameSync(tmp, path);
      return { ok: true, data: body };
    } catch {
      return fail("本机会话未保存，请检查磁盘和目录权限。");
    } finally {
      rmSync(tmp, { force: true });
    }
  };
}
