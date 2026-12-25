import { readCompactReply } from "./compact-reply";
import { connectAnalysis } from "./client";
export const trial =
  (import.meta as ImportMeta & { env?: Record<string, string> }).env
    ?.VITE_COMPACT_TRIAL === "1";
export async function call(
  action: string,
  args: Record<string, unknown> = {},
  file?: File,
) {
  const { token } = await connectAnalysis();
  const res = await fetch(
    file
      ? "/api/compact/import?" +
          new URLSearchParams(args as Record<string, string>)
      : "/api/compact",
    {
      method: "POST",
      headers: { "x-riverline-session": token },
      body: file ?? JSON.stringify({ action, ...args }),
    },
  );
  const data = await res.json();
  return readCompactReply(action, res.ok, data);
}
