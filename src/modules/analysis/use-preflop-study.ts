import { useEffect, useState } from "react";
import type { PreflopStudyNode, PreflopStudySource } from "./preflop-study";
import { callAnalysis, connectAnalysis } from "./client";

export function usePreflopStudy(
  path: number[],
  player?: 0 | 1,
  dataset?: PreflopStudySource,
  revision = 0,
  enabled = true,
) {
  const [value, setValue] = useState<PreflopStudyNode>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    setValue(undefined);
    if (!enabled) {
      setError("");
      setLoading(false);
      return;
    }
    setError("");
    setLoading(true);
    void (async () => {
      let offset: number | null = 0;
      let result: PreflopStudyNode | undefined;
      while (offset !== null && active) {
        const page: PreflopStudyNode = (
          await callAnalysis<PreflopStudyNode>(
            await connectAnalysis(),
            "real_preflop_query",
            { path, player, dataset, offset, limit: 200 },
          )
        ).data;
        result = result
          ? { ...page, items: [...result.items, ...page.items] }
          : page;
        offset = page.nextOffset;
      }
      if (active) setValue(result);
    })()
      .catch((e) => {
        if (active) setError(String(e));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [JSON.stringify(path), player, dataset, revision, enabled]);
  return { value, error, loading };
}
