import {
  drawLabels,
  displayDrawFilter,
  madeLabels,
  madeDetailLabels,
  type MadeDetail,
  emptyNodeFilters,
  type NodeFilters,
} from "./hand-classification";
import { equityBuckets, fisherEquityBuckets, fisherFineEquityBuckets } from "./workbench-data";
import { actionLabel } from "./action-label";
const toggle = <T extends string>(values: T[], value: T) =>
  values.includes(value)
    ? values.filter((v) => v !== value)
    : [...values, value];
export function NodeFilterControls({
  value,
  onChange,
  actions,
  variant = "default",
  showDraws = true,
}: {
  value: NodeFilters;
  onChange: (v: NodeFilters) => void;
  actions: string[];
  variant?: "default" | "fisher";
  showDraws?: boolean;
}) {
  return (
    <section aria-label="组合筛选" className="study-filters">
      <h4>
        组合筛选 ·{" "}
        {
          Object.values(value)
            .flat()
            .filter((v) => v !== "all").length
        }{" "}
        个条件
      </h4>
      <fieldset>
        <legend>成牌</legend>
        {madeLabels.map((v) => (
          <button
            key={v}
            aria-label={`成牌筛选 ${v}`}
            aria-pressed={value.made.includes(v)}
            onClick={() => onChange({ ...value, made: toggle(value.made, v) })}
          >
            {v}
          </button>
        ))}
      </fieldset>
      {variant === "fisher" && (
        <div className="hu-made-disclosures">
          {(["一对", "三条"] as const).map((name, i) => (
            <details key={name}>
              <summary>{name}细分</summary>
              <fieldset>
                <legend>{name}细分</legend>
                {(i === 0
                  ? madeDetailLabels.slice(0, 5)
                  : madeDetailLabels.slice(5)
                ).map((label) => (
                  <button
                    type="button"
                    key={label}
                    aria-label={"成牌细分 " + label}
                    aria-pressed={value.madeDetail?.includes(label) ?? false}
                    onClick={() =>
                      onChange({
                        ...value,
                        madeDetail: toggle<MadeDetail>(
                          value.madeDetail ?? [],
                          label,
                        ),
                      })
                    }
                  >
                    {label}
                  </button>
                ))}
              </fieldset>
            </details>
          ))}
        </div>
      )}
      {showDraws && (
        <fieldset>
          <legend>听牌</legend>
          {drawLabels.map((v) => (
            <button
              key={displayDrawFilter(v)}
              aria-label={`听牌筛选 ${displayDrawFilter(v)}`}
              aria-pressed={value.draws.includes(v)}
              onClick={() =>
                onChange({ ...value, draws: toggle(value.draws, v) })
              }
            >
              {displayDrawFilter(v)}
            </button>
          ))}
        </fieldset>
      )}
      <fieldset>
        <legend>私牌花色</legend>
        {(["c", "d", "h", "s"] as const).map((v) => (
          <button
            key={v}
            data-filter-suit={v}
            aria-label={{ c: "梅花 ♣", d: "方片 ♦", h: "红桃 ♥", s: "黑桃 ♠" }[v]}
            aria-pressed={value.suits.includes(v)}
            onClick={() =>
              onChange({ ...value, suits: toggle(value.suits, v) })
            }
          >
            {{ c: "♣", d: "♦", h: "♥", s: "♠" }[v]}
          </button>
        ))}
      </fieldset>
      <fieldset>
        <legend>行动正频率</legend>
        {actions.map((v) => (
          <button
            key={v}
            aria-pressed={value.actions.includes(v)}
            onClick={() =>
              onChange({ ...value, actions: toggle(value.actions, v) })
            }
          >
            {actionLabel(v)}
          </button>
        ))}
      </fieldset>
      <fieldset>
        <legend>权益分档（EQ）</legend>
        {(variant === "fisher" ? fisherFineEquityBuckets : equityBuckets).map(
          (v) => (
            <button
              key={v.id}
              aria-pressed={value.equity === v.id}
              onClick={() => onChange({ ...value, equity: v.id })}
            >
              {v.label}
            </button>
          ),
        )}
      </fieldset>
      <button onClick={() => onChange(emptyNodeFilters)}>
        清除全部组合筛选
      </button>
      <p>
        同维OR、跨维AND；只筛选显示。成牌为最佳五张，直接听牌可重叠；EQ基准始终为原对手范围。
      </p>
    </section>
  );
}
export function ActiveNodeFilters({
  value,
  onChange,
}: {
  value: NodeFilters;
  onChange: (v: NodeFilters) => void;
}) {
  return (
    <div className="study-active-filters" aria-label="已启用筛选">
      {(["made", "draws", "suits", "actions"] as const).flatMap((key) =>
        value[key].map((v) => (
          <button
            key={`${key}:${v}`}
            onClick={() =>
              onChange({ ...value, [key]: value[key].filter((x) => x !== v) })
            }
          >
            {key === "actions" ? actionLabel(v) : key === "draws" ? displayDrawFilter(v) : v} ×
          </button>
        )),
      )}
      {value.madeDetail?.map((label) => (
        <button
          key={label}
          type="button"
          onClick={() =>
            onChange({
              ...value,
              madeDetail: value.madeDetail?.filter((v) => v !== label),
            })
          }
        >
          {label} ×
        </button>
      ))}
      {value.equity !== "all" && (
        <button onClick={() => onChange({ ...value, equity: "all" })}>
          EQ{" "}
          {
            [...equityBuckets, ...fisherEquityBuckets, ...fisherFineEquityBuckets].find(
              (v) => v.id === value.equity,
            )?.label
          }{" "}
          ×
        </button>
      )}
    </div>
  );
}
