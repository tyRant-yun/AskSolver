import { desktopPath } from "../../contracts/desktop-platform";
export async function desktopRequest(
  op: string,
  id?: string,
  signal?: AbortSignal,
) {
  const limit = AbortSignal.timeout(op === "diagnose" ? 60000 : 10000);
  const response = await fetch(desktopPath, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ op, id }),
    cache: "no-store",
    redirect: "error",
    signal: signal ? AbortSignal.any([signal, limit]) : limit,
  });
  if (!response.ok) throw Error("Desktop status unavailable");
  return response.json() as Promise<unknown>;
}

export function size(bytes: number) {
  return bytes >= 2 ** 30
    ? (bytes / 2 ** 30).toFixed(1) + " GiB"
    : Math.round(bytes / 1048576) + " MiB";
}
