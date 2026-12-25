import type { Input, Reply, ToolName } from "./domain";
import type { RealTool } from "./real-domain";
export type Connection = {
  workspaceId: string;
  token: string;
  defaultHuPreflopSource?: "hu-v1" | "hu-open-fold" | null;
  revision: number;
  independentFlopRoundLimit?: number;
  residentFlop?: boolean;
  residentRiverBinary16?: boolean;
  residentDcfr?: boolean;
  residentDirectFull?: boolean;
  residentReducedSave?: boolean;
  residentStorageTargets?: readonly import("../../../contracts/solver/storage-target").StorageProfile[];
  residentIssue?: "python" | "driver";
  agentDevTrace?: boolean;
  apiBase?: string;
};
export const isMountedReference = () =>
  typeof location !== "undefined" &&
  location.pathname === "/solver/real" &&
  new URLSearchParams(location.search).get("reference") === "hu-v1";
export type FixedReferenceEntry = {
  name: string;
  url: string;
  quality: number;
};
export async function readFixedReferenceCatalog(): Promise<FixedReferenceEntry | null> {
  const response = await fetch("/api/analysis/reference-catalog");
  if (!response.ok) return null;
  return ((await response.json()) as { reference: FixedReferenceEntry | null })
    .reference;
}
export async function connectAnalysis(): Promise<Connection> {
  const reference = isMountedReference();
  const apiBase = reference ? "/api/analysis/reference" : "/api/analysis";
  const response = await fetch(`${apiBase}/session`);
  if (!response.ok)
    throw Error(
      reference
        ? "本机没有可用的固定参考。请回到研究库。"
        : "本地运行时未连接。请使用 npm run dev 启动。",
    );
  return { ...((await response.json()) as Connection), apiBase };
}
export async function callAnalysis<T>(
  connection: Connection,
  tool: ToolName | RealTool,
  input: Partial<Input> | Record<string, unknown> = {},
): Promise<{
  data: T;
  revision: number;
  refs: Extract<Reply, { ok: true }>["artifactRefs"];
}> {
  const response = await fetch(
    `${connection.apiBase ?? "/api/analysis"}/call`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Riverline-Session": connection.token,
      },
      body: JSON.stringify({
        tool,
        input: {
          workspaceId: connection.workspaceId,
          requestId: crypto.randomUUID(),
          expectedRevision: connection.revision,
          ...input,
        },
      }),
    },
  );
  const result = (await response.json()) as Reply;
  if (!result.ok) throw Error(`${result.code} · ${result.message}`);
  return {
    data: result.data as T,
    revision: result.revision,
    refs: result.artifactRefs,
  };
}
