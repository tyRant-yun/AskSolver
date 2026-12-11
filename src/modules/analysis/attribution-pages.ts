import type { HuAttribution } from "./HuAttributionView";
import { comboKey } from "./workbench-data";

export function pageAttribution(
  data: HuAttribution,
  offset: number,
  limit: number,
  query: string,
): HuAttribution {
  const rows = data.rows.slice(offset, offset + limit);
  return {
    ...data,
    rows,
    page: {
      query,
      offset,
      total: data.rows.length,
      next:
        offset + rows.length < data.rows.length
          ? offset + rows.length
          : undefined,
    },
    runout: data.runout
      ? {
          ...data.runout,
          eventByCombo: Object.fromEntries(
            rows.map((row) => {
              const key = comboKey(row.combo);
              const weight = data.runout!.eventByCombo[key];
              if (!Number.isFinite(weight) || weight < 0 || weight > 1 + 1e-8)
                throw Error("河牌出张权重与固定解行不一致");
              return [key, weight];
            }),
          ),
        }
      : undefined,
  };
}

export async function readAttributionPages(
  load: (offset: number) => Promise<HuAttribution>,
): Promise<HuAttribution> {
  const first = await load(0);
  const query = first.page?.query;
  const total = first.page?.total;
  if (!query || !Number.isInteger(total) || total! < 0 || total! > 1326)
    throw Error("未能核对 EV 构成的完整分页");
  const rows: HuAttribution["rows"] = [];
  const weights: Record<string, number> = {};
  const seen = new Set<string>();
  let result = first;
  for (;;) {
    const p = result.page;
    if (
      !p ||
      p.query !== query ||
      p.total !== total ||
      p.offset !== rows.length ||
      result.solution.id !== first.solution.id ||
      result.solution.contentHash !== first.solution.contentHash ||
      result.player !== first.player ||
      result.visitedNodes !== first.visitedNodes ||
      result.limit !== first.limit ||
      result.referenceEv !== first.referenceEv ||
      Boolean(result.runout) !== Boolean(first.runout)
    )
      throw Error("EV 构成分页的固定解或查询口径不一致");
    for (const row of result.rows) {
      const k = comboKey(row.combo);
      if (seen.has(k)) throw Error("EV 构成分页返回重复手牌");
      if (
        row.coverage === "available" &&
        (Boolean(result.referenceEv) !== (row.cachedNodeEv !== undefined) ||
          (row.cachedNodeEv !== undefined &&
            !Number.isFinite(row.cachedNodeEv)))
      )
        throw Error("EV 构成分页的固定策略参考与量化缓存不一致");
      seen.add(k);
      if (result.runout) {
        const weight = result.runout.eventByCombo[k];
        if (!Number.isFinite(weight) || weight < 0 || weight > 1 + 1e-8)
          throw Error("EV 构成分页缺少河牌权重");
        weights[k] = weight;
      }
      rows.push(row);
    }
    if (p.next === undefined) break;
    if (!result.rows.length || p.next !== rows.length || p.next >= total!)
      throw Error("EV 构成分页未能推进");
    result = await load(p.next);
  }
  if (rows.length !== total) throw Error("EV 构成分页尚未完整");
  const { page: _, ...full } = first;
  return {
    ...full,
    rows,
    runout: first.runout
      ? { ...first.runout, eventByCombo: weights }
      : undefined,
  };
}
