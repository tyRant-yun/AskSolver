import { useState } from "react";

/** Display preferences must never invalidate a study or require writable storage. */
export function useStudyPreference<T extends string>(
  key: string,
  options: readonly T[],
  fallback: T,
) {
  const [value, setValue] = useState<T>(() => {
    try {
      const saved = window.localStorage.getItem(key);
      return options.find((option) => option === saved) ?? fallback;
    } catch {
      return fallback;
    }
  });
  function change(next: T) {
    setValue(next);
    try {
      window.localStorage.setItem(key, next);
    } catch {
      // Private browsing may only allow a session preference.
    }
  }
  return [value, change] as const;
}
