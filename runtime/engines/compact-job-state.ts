export type CompactJobOwner = "desktop" | "research" | "import";

/** Short-lived status for the legacy single-slot worker, not a persisted catalog.
 * Retain recent terminal jobs so a late poll cannot observe a different job.
 */
export function compactJobStates<T extends {
  stage: string;
  id?: string;
  owner?: CompactJobOwner;
}>(initial: T, keep = 64) {
  let latest = initial, desktop = initial;
  const byId = new Map<string, T>();
  return {
    set(next: T) {
      latest = next;
      if (next.owner === "desktop") desktop = next;
      if (next.id) {
        byId.delete(next.id);
        byId.set(next.id, next);
        while (byId.size > keep) byId.delete(byId.keys().next().value!);
      }
      return next;
    },
    get(id?: string, owner?: CompactJobOwner) {
      if (id !== undefined) {
        const found = byId.get(id);
        return found && (!owner || found.owner === owner) ? found : undefined;
      }
      return owner === "desktop" ? desktop : latest;
    },
  };
}
