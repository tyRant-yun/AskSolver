import { freemem } from "node:os";
import { join } from "node:path";
import { DesktopResourceError } from "../desktop-platform.ts";
import { policyFailureDetail } from "../engines/policy-hybrid-reader.ts";
import { write } from "./managed-studies.ts";

type Lane = "root" | "equity" | "values";
const codes = new Set([
  "POLICY_VALUE_RESOURCE_LIMIT", "POLICY_VALUE_UNAVAILABLE", "POLICY_VALUE_TIMEOUT",
  "POLICY_VALUE_IDENTITY", "POLICY_VALUE_EVICTED", "OFFLINE_ARCHIVE_INVALID", "BUSY",
]);

// One bounded snapshot per workspace. Preserve the first cause for each lane
// in this process even when a later poll, retry or sibling request succeeds.
export function policyReadDiagnostics(directory: string) {
  const first = new Map<Lane, object>();
  return function record(lane: Lane, error: unknown) {
    if (first.has(lane) || !(error instanceof Error) || error.name === "AbortError") return;
    try {
      const code = "code" in error ? error.code : undefined;
      const scheduler = error instanceof DesktopResourceError;
      if (!scheduler && (typeof code !== "string" || !codes.has(code))) return;
      // Only a validated reader reply or scheduler grant can supply detail.
      // Never persist URLs, IDs, requests, native error strings or stack traces.
      const { reason, limitDetail: d } = policyFailureDetail(error);
      first.set(lane, {
        lane, code, at: new Date().toISOString(), physicalFreeBytesAtReport: freemem(),
        reason,
        limit: d && { unit: d.unit, stage: d.stage, required: d.required, limit: d.limit },
        scheduler: scheduler ? {
          resource: error.resource, required: error.required, available: error.available,
        } : undefined,
      });
      write(join(directory, "last-policy-failure.json"), {
        schema: "policy-read-failure/1", first: [...first.values()],
      });
    } catch {
      // A full or read-only workspace must not change the evaluation result.
    }
  };
}
