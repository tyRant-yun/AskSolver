import { readCompactReply } from "./compact-reply";
import { connectAnalysis } from "./client";
export const trial =
  (import.meta as ImportMeta & { env?: Record<string, string> }).env
    ?.VITE_COMPACT_TRIAL === "1";
export async function call(
  action: string,
  args: Record<string, unknown> = {},
  file?: File | { native: "zh-CN" | "en" },
) {
  const { token } = await connectAnalysis();
  const native = file && "native" in file ? file.native : undefined;
  const res = await fetch(
    file
      ? "/api/compact/import?" +
          new URLSearchParams(native ? { native } : (args as Record<string, string>))
      : "/api/compact",
    {
      method: "POST",
      headers: { "x-riverline-session": token },
      body: file && "native" in file ? undefined : file ?? JSON.stringify({ action, ...args }),
    },
  );
  if (native && res.status === 204) return undefined;
  const data = await res.json();
  return readCompactReply(action, res.ok, data);
}
