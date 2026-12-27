import type { IncomingMessage, ServerResponse } from "node:http";
import { recentCommand } from "../contracts/desktop-workspace.ts";
import type { DesktopPlatform } from "./desktop-platform.ts";
import type {
  RecentCommand,
  RecentResponse,
} from "../contracts/desktop-workspace.ts";

// The catalog remains the sole authority for names, registration and availability.
// Shortcuts cannot authorize an operation or cause the reader to open a file.
export function desktopRecents(
  platform: Pick<DesktopPlatform, "visit" | "recent">,
  catalog: {
    recentTitles: (digests: readonly string[]) => Map<string, string>;
  },
  allowed: () => boolean,
) {
  let sequence = 0;
  let current: string | undefined;
  return {
    begin(key: string, q: URLSearchParams) {
      if (
        !allowed() ||
        !/^study-[0-9a-f]{64}$/.test(key) ||
        ["player", "report", "combo", "values", "equity"].some((name) =>
          q.has(name),
        )
      )
        return;
      const serial = ++sequence;
      return (digest: string) => {
        if (serial !== sequence || !allowed() || key !== "study-" + digest)
          return;
        if (current === digest && q.has("path")) return;
        try {
          if (!catalog.recentTitles([digest]).has(digest)) return;
          current = digest;
          platform.visit(digest);
        } catch {
          // The caller has already delivered the policy. Never fail a completed
          // read when the catalog or the private stream has become unavailable.
        }
      };
    },
    async request(
      command: RecentCommand,
      signal?: AbortSignal,
    ): Promise<RecentResponse | undefined> {
      if (!allowed()) return;
      // A response from before a user removal must not reinsert a forgotten row.
      if (command.op === "forget") {
        ++sequence;
      }
      const reply = await platform.recent(command, signal);
      if (!allowed() || signal?.aborted) return;
      const titles = catalog.recentTitles(reply.entries.map((r) => r.digest));
      const entries = reply.entries.flatMap((r) => {
        const title = titles.get(r.digest);
        return title === undefined ? [] : [{ ...r, title }];
      });
      return { mode: reply.mode, entries };
    },
  };
}

export async function serveRecents(
  recent: ReturnType<typeof desktopRecents>,
  req: IncomingMessage,
  res: ServerResponse,
  respond: (code: number, value: unknown) => void,
) {
  const ctrl = new AbortController();
  const stop = () => ctrl.abort();
  res.once("close", stop);
  try {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 256) {
        respond(413, {});
        return;
      }
      chunks.push(chunk);
    }
    let input: RecentCommand;
    try {
      input = recentCommand.parse(
        JSON.parse(Buffer.concat(chunks).toString("utf8")),
      );
    } catch {
      respond(400, {});
      return;
    }
    if (res.destroyed) return;
    const result = await recent.request(input, ctrl.signal);
    if (!result) {
      respond(403, {});
      return;
    }
    if (input.op === "forget" && result.mode !== "ready") {
      respond(409, {});
      return;
    }
    respond(200, result);
  } catch {
    respond(503, {});
  } finally {
    res.removeListener("close", stop);
  }
}
