import { Fragment, useMemo, useState } from "react";
import { displayMass } from "./range-selection";
import { tr } from "./studio-scene";
import type { Side } from "./studio-pair";
import type { SceneStep } from "./studio-scene";
import { charges } from "./studio-costs";
import { compareVersions, type Version } from "./studio-versions";
import { lineLabel, tableLabel } from "./RangeScenarioSettings";
import css from "./RangeVersions.module.css";

type Props = {
  current: SceneStep;
  versions: Version[];
  active?: Version;
  side: Side;
  board: readonly string[];
  boardIssue: string;
};
const pretty = (n: number) => {
  const v = Number(Math.abs(n).toFixed(4));
  return v || !n ? String(v) : "<0.0001";
};
const sign = (n: number) => (n === 0 ? "0" : (n > 0 ? "+" : "−") + pretty(n));
function Value({
  value,
  base,
  reference,
  moved = false,
}: {
  value: number;
  base: number;
  reference: boolean;
  moved?: boolean;
}) {
  const diff = value - base;
  return (
    <td data-anchor={reference || undefined}>
      <div className={css.value} title={displayMass(value, true) + "%"}>
        <i>
          <span style={{ width: Math.min(100, value) + "%" }} />
        </i>
        <b>{pretty(value)}%</b>
        {!reference && (
          <small data-shift={diff > 0 ? "up" : diff < 0 ? "down" : undefined}>
            {!diff && moved ? tr("换花色", "Suits") : sign(diff)}
          </small>
        )}
      </div>
    </td>
  );
}
export function VersionComparison({
  current,
  versions,
  active,
  side,
  board,
  boardIssue,
}: Props) {
  const [remove, exclude] = useState(false);
  const [changed, only] = useState(false);
  const [search, filter] = useState("");
  const [expanded, expand] = useState("");
  const [seat, select] = useState(side);
  const base = active ? versions.indexOf(active) + 1 : 0;
  const entries = useMemo(
    () => [
      {
        name: tr("当前", "Current"),
        snapshot: current.snapshot,
        recipe: current.form.line === "custom" ? undefined : current.form,
      },
      ...versions,
    ],
    [current, versions],
  );
  const weights = useMemo(
    () => entries.map((e) => e.snapshot[seat]),
    [entries, seat],
  );
  const { columns, rows, possible } = useMemo(
    () => compareVersions(weights, base, remove ? board : []),
    [weights, base, remove, board],
  );
  const query = search.trim().toLowerCase();
  const list = rows.filter(
    (r) =>
      r.count &&
      (!versions.length || !changed || r.change > 0) &&
      (r.label.toLowerCase().includes(query) ||
        r.combos.some((c) => c.toLowerCase().includes(query))),
  );
  return (
    <div className={css.comparison}>
      <div className={css.tools}>
        <div className={css.seats}>
          {(["oop", "ip"] as const).map((s) => (
            <button key={s} aria-pressed={seat === s} onClick={() => select(s)}>
              {s.toUpperCase()}
            </button>
          ))}
        </div>
        <input
          aria-label={tr("手牌筛选", "Filter hands")}
          placeholder={tr("AA、A5s 或 AsAh", "AA, A5s or AsAh")}
          value={search}
          onChange={(e) => {
            const text = e.target.value;
            filter(text);
            if (text.trim().length === 4)
              expand(
                rows.find((r) =>
                  r.combos.some(
                    (c) => c.toLowerCase() === text.trim().toLowerCase(),
                  ),
                )?.label ?? "",
              );
          }}
          maxLength={8}
        />
        <label>
          <input
            type="checkbox"
            checked={!!versions.length && changed}
            disabled={!versions.length}
            onChange={(e) => only(e.target.checked)}
          />
          {tr("只看变化", "Changes only")}
        </label>
        {!!board.length && (
          <label>
            <input
              type="checkbox"
              aria-label={tr("排除公牌阻断", "Exclude blocked")}
              checked={remove}
              onChange={(e) => exclude(e.target.checked)}
            />
            {tr("排除公牌阻断", "Exclude blocked")} · {board.join(" ")}
          </label>
        )}
        <small>
          {list.length} {tr("类", "classes")} · {possible}{" "}
          {tr("种组合", "combos")}
        </small>
      </div>
      {boardIssue && (
        <p>
          {tr(
            "公牌无效，显示原始权重。",
            "Invalid board. Showing raw weights.",
          )}{" "}
          {boardIssue}
        </p>
      )}
      <div className={css.table}>
        <table
          style={{ minWidth: 150 + entries.length * 198 }}
          aria-label={tr("逐手比较", "Hand comparison")}
        >
          <thead>
            <tr>
              <th>
                {tr("同席位比较", "Same seat")}
                <small>{tr("桌型 · 位置 · 底池", "Table · seat · pot")}</small>
                <small>{tr("加权组数 · 占比", "Combos · share")}</small>
                <small>{tr("相对基准增减", "Gains and losses")}</small>
                <small>{tr("交集 · 阻断", "Common · blocked")}</small>
              </th>
              {entries.map(({ name, snapshot: s, recipe }, i) => {
                const stats = columns[i];
                const context = [
                  tableLabel(s.table),
                  s.seats[seat],
                  lineLabel(recipe?.line ?? s.line),
                  s.potCbb / 100 + " bb",
                  ...(charges(s.table, recipe?.costs)
                    ? [tr("含前注或抽水", "Ante / fee")]
                    : []),
                ].join(" · ");
                return (
                  <th key={i} scope="col" data-anchor={i === base || undefined}>
                    <strong title={name}>
                      {name}
                      {i === base ? " · " + tr("基准", "Base") : ""}
                    </strong>
                    <small title={context}>{context}</small>
                    <b title={displayMass(stats.mass, true)}>
                      {pretty(stats.mass)} · {pretty(stats.coverage)}%
                    </b>
                    <small>
                      <span data-shift="up">+{pretty(stats.added)}</span> /{" "}
                      <span data-shift="down">−{pretty(stats.removed)}</span>
                    </small>
                    <small>
                      {pretty(stats.common)} · {pretty(stats.blocked)}
                    </small>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {list.map((row) => {
              const detail = expanded === row.label;
              const toggle = () => expand(detail ? "" : row.label);
              return (
                <Fragment key={row.label}>
                  <tr onClick={event => {
                    if ((event.target as Element).closest("button") || window.getSelection()?.isCollapsed === false) return;
                    event.currentTarget.querySelector("button")?.focus({preventScroll: true});
                    toggle();
                  }}>
                    <th scope="row">
                      <button
                        onClick={toggle}
                        aria-label={(detail ? tr("收起 ", "Collapse ") : tr("展开 ", "Expand ")) + row.label}
                        aria-expanded={detail}
                      >
                        {detail ? "▾" : "▸"} {row.label}{" "}
                        <small>{row.count}</small>
                      </button>
                    </th>
                    {row.masses.map((n, i) => (
                      <Value
                        key={i}
                        value={(n / row.count) * 100}
                        base={(row.masses[base] / row.count) * 100}
                        reference={i === base}
                        moved={row.combos.some(
                          (c) =>
                            (weights[i][c] ?? 0) !== (weights[base][c] ?? 0),
                        )}
                      />
                    ))}
                  </tr>
                  {detail &&
                    row.combos.map((c) => (
                      <tr data-combo={c} key={c}>
                        <th scope="row">{c}</th>
                        {weights.map((w, i) => (
                          <Value
                            key={i}
                            value={(w[c] ?? 0) / 100}
                            base={(weights[base][c] ?? 0) / 100}
                            reference={i === base}
                          />
                        ))}
                      </tr>
                    ))}
                </Fragment>
              );
            })}
          </tbody>
        </table>
        {!list.length && (
          <p className={css.empty}>
            {tr(
              "筛选后没有可比较的差异或手牌。",
              "No matching hands or differences.",
            )}
          </p>
        )}
      </div>
      <small>
        {tr(
          "同席位的平均到达权重，变化以百分点计。",
          "Mean reach for the same seat. Changes are in percentage points.",
        )}
      </small>
    </div>
  );
}
