import {
  drawLabels,
  madeLabels,
  emptyNodeFilters,
  type NodeFilters,
} from "./hand-classification";
import { equityBuckets } from "./workbench-data";
import { actionLabel } from "./action-label";
export function NodeFilterControls({
  value,
  onChange,
  actions,
}: {
  value: NodeFilters;
  onChange: (v: NodeFilters) => void;
  actions: string[];
}) {
  return (
    <details aria-label="组合筛选">
      <summary>
        组合筛选 ·{" "}
        {
          Object.values(value)
            .flat()
            .filter((v) => v !== "all").length
        }{" "}
        个条件
      </summary>
      <p>
        同维度 OR、不同维度
        AND；只筛选显示，不改范围或对手EQ基准。成牌按公共牌与私牌最佳五张；听牌可重叠，包含公共牌自身形成的听牌。顺子多出路包含两头及双卡顺。
      </p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
        <label>
          成牌类别
          <select
            aria-label="成牌类别筛选"
            multiple
            value={value.made}
            onChange={(e) =>
              onChange({
                ...value,
                made: madeLabels.filter((v) =>
                  [...e.target.selectedOptions].some((o) => o.value === v),
                ),
              })
            }
          >
            {madeLabels.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <label>
          听牌类别
          <select
            aria-label="听牌类别筛选"
            multiple
            value={value.draws}
            onChange={(e) =>
              onChange({
                ...value,
                draws: drawLabels.filter((v) =>
                  [...e.target.selectedOptions].some((o) => o.value === v),
                ),
              })
            }
          >
            {drawLabels.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <label>
          私牌花色
          <select
            aria-label="花色筛选"
            multiple
            value={value.suits}
            onChange={(e) =>
              onChange({
                ...value,
                suits: (["c", "d", "h", "s"] as const).filter((v) =>
                  [...e.target.selectedOptions].some((o) => o.value === v),
                ),
              })
            }
          >
            {["c", "d", "h", "s"].map((v) => (
              <option key={v} value={v}>
                {{ c: "梅花", d: "方块", h: "红桃", s: "黑桃" }[v]}
              </option>
            ))}
          </select>
        </label>
        <label>
          行动正频率
          <select
            aria-label="行动筛选"
            multiple
            value={value.actions}
            onChange={(e) =>
              onChange({
                ...value,
                actions: [...e.target.selectedOptions].map((o) => o.value),
              })
            }
          >
            {actions.map((v) => (
              <option key={v} value={v}>
                {actionLabel(v)}
              </option>
            ))}
          </select>
        </label>
        <label>
          EQ区间
          <select
            aria-label="EQ区间筛选"
            value={value.equity}
            onChange={(e) => {
              const equity = equityBuckets.find(
                (v) => v.id === e.target.value,
              )?.id;
              if (equity) onChange({ ...value, equity });
            }}
          >
            {equityBuckets.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <button onClick={() => onChange(emptyNodeFilters)}>
        清除全部组合筛选
      </button>
      <p>
        当前条件：
        {[
          ...value.made,
          ...value.draws,
          ...value.suits,
          ...value.actions,
          ...(value.equity === "all" ? [] : [value.equity]),
        ].join(" / ") || "全部组合"}
      </p>
    </details>
  );
}
