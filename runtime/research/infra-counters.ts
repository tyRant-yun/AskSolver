export const infraCounterFields = [
  "projectedResponses",
  "incompleteProjections",
  "originalEvidenceBytes",
  "projectedEvidenceBytes",
  "providerInputBytes",
  "maxProviderInputBytesSeen",
  "providerRequestCount",
  "providerInputDenied",
  "requestedCompletionTokens",
  "cacheHits",
  "cacheMisses",
  "cacheLoads",
  "cacheEvictions",
  "cacheRejected",
  "cacheInvalidations",
  "cacheEntries",
  "cacheBytes",
] as const;
export type InfraCounters = Partial<
  Record<(typeof infraCounterFields)[number], number>
>;
/** Accept only bounded structural numbers; reject text, raw payload or secrets.
 * These are observations, not provider token usage, access grants or receipts.
 */
export function infraCounters(raw: unknown): InfraCounters {
  if (!raw || typeof raw !== "object") return {};
  const data = raw as Record<string, unknown>;
  const result: InfraCounters = {};
  for (const key of infraCounterFields) {
    const value = data[key];
    if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0)
      result[key] = value;
  }
  return result;
}
