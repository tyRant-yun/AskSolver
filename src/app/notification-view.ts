import type { ComputeJob } from "../../contracts/compute-jobs.ts";
import type {
  DesktopTask,
  DesktopSnapshot,
} from "../../contracts/desktop-platform.ts";
import {
  noticeMatches,
  type NoticeAudience,
} from "../../contracts/notice-audience.ts";
import type { NoticeResponse } from "../../contracts/notices.ts";
import type { ProductLocale } from "../../contracts/product-locale.ts";

// Derive these hints from authorized snapshots only. They never appear in
// a feed request, a read receipt or a persistent hardware profile.
export function notificationView(
  raw: NoticeResponse | undefined,
  locale: ProductLocale,
  jobs: readonly ComputeJob[],
  desktop?: DesktopSnapshot,
) {
  const engines = new Set<"cpu" | "gpu" | "policy" | "lock">();
  for (const job of jobs) engines.add(job.engine);
  const connected = desktop?.connected ? desktop : undefined;
  const activity: DesktopTask[] = [];
  if (raw && connected) {
    for (const row of connected.tasks) {
      if (row.startedAt) {
        if (row.kind === "node-lock") engines.add("lock");
        if (
          row.kind === "policy" ||
          row.kind === "values" ||
          row.kind === "equity"
        )
          engines.add("policy");
      }
      // CPU, GPU and research already have their authoritative domain receipts.
      // A finished scheduler attempt alone cannot certify an archive save.
      if (row.kind === "cpu" || row.kind === "gpu" || row.kind === "research")
        continue;
      if (
        row.status === "failed" ||
        row.status === "interrupted" ||
        (row.status === "succeeded" &&
          ["update", "verify", "node-lock"].includes(row.kind))
      )
        activity.push(row);
    }
  }
  const local: NoticeAudience = {
    engines,
    adapters: connected?.adapters ?? [],
    locale,
  };
  const visible = ({ id }: { id: string }) => noticeMatches(id, local);
  const data = raw && {
    ...raw,
    remote: raw.remote.filter(visible).sort((a,b) =>
      Date.parse(b.publishedAt) - Date.parse(a.publishedAt)),
    history: raw.history.filter(visible),
  };
  const unread =
    (data?.remote.filter((n) => !n.read).length ?? 0) +
    (data?.local.filter((n) => !n.read).length ?? 0) +
    activity.filter((n) => !n.read).length;
  return {
    data,
    activity,
    unread,
    important: !!data?.remote.some(
      (n) => !n.read && n.severity === "important",
    ),
  };
}
