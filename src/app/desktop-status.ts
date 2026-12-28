import { desktopPath, type DesktopTask } from "../../contracts/desktop-platform";
export const activeTask = (v: DesktopTask) =>
  ["queued", "paused", "running", "cancelling"].includes(v.status);

// Research previews and runs share this queue. A successful task alone
// cannot prove a study was published.
export function backgroundCpu(tasks: DesktopTask[]) {
  const rows = tasks.filter(t => t.kind === "cpu" && t.priority === "background");
  rows.sort((a, b) => Number(activeTask(b)) - Number(activeTask(a)) || b.updatedAt - a.updatedAt);
  return rows[0];
}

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
