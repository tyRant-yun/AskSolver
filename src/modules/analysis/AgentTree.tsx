import { useMemo, useState } from "react";
import { normalizeCpuRaiseToken } from "../../../contracts/solver/cpu-menu";
import {
  solvePlan,
  type SolvePlan,
} from "../../../contracts/research-solve.ts";
import { Board } from "../../shared/ui";
import { menuError, streetNames, treePlanner } from "./tree-planner";
import "./agent-tree.css";

type Props = {
  plan: unknown;
  scenario?: string;
  disabled: boolean;
  onPreview: (plan: SolvePlan) => Promise<void>;
  onDirtyChange?: (dirty: boolean) => void;
};

const tiers = [
  ["quick", "快速", "每席一个首注，最多一次加注"],
  ["standard", "标准", "比较两种首注，最多一次加注"],
  ["deep", "深入", "增加首注与再加注分支"],
] as const;

function fields(streets: SolvePlan["streets"]) {
  return streets.map((s) => ({
    oop: s.oopBetsPct.join(", "),
    ip: s.ipBetsPct.join(", "),
    raises: s.raises.join(", "),
    cap: s.raiseCap,
  }));
}
type Fields = ReturnType<typeof fields>;

function parseMenus(rows: Fields) {
  const split = (v: string) => (v.trim() ? v.trim().split(/\s*[,，]\s*/) : []);
  const bets = (v: string) =>
    split(v).map((t) =>
      /^\d+(\.\d{1,2})?[%％]?$/.test(t) ? Number(t.replace(/[%％]$/, "")) : NaN,
    );
  return rows.map((row) => ({
    oopBetsPct: bets(row.oop),
    ipBetsPct: bets(row.ip),
    raises: row.cap ? split(row.raises).map(normalizeCpuRaiseToken) : [],
    raiseCap: row.cap,
  }));
}

export function AgentTree({ plan: raw, scenario, ...props }: Props) {
  const model = useMemo(() => {
    const parsed = solvePlan.safeParse(raw);
    if (!parsed.success) return { error: "求解方案格式不完整，请重新生成。" };
    const plan = parsed.data;
    try {
      return { plan, planner: treePlanner(plan, scenario) };
    } catch (error) {
      return {
        error:
          error instanceof Error ? error.message : "无法解析范围，请核对方案。",
      };
    }
  }, [raw, scenario]);
  if (!model.plan) return <div role="alert">{model.error}</div>;
  return <TreeEditor {...props} plan={model.plan} planner={model.planner} />;
}

function TreeEditor({
  plan,
  planner,
  disabled,
  onPreview,
  onDirtyChange,
}: Omit<Props, "plan"> & {
  plan: SolvePlan;
  planner: ReturnType<typeof treePlanner>;
}) {
  const [rows, setRows] = useState(() => fields(plan.streets));
  const [tier, setTier] = useState<(typeof tiers)[number][0]>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const busy = pending || disabled;
  const original = fields(plan.streets);
  const isDirty = (next: Fields) =>
    JSON.stringify(next) !== JSON.stringify(original);
  const dirty = isDirty(rows);
  const names = streetNames.slice(plan.board.length - 3);
  const menus = parseMenus(rows);
  const issues = menus.map(menuError);
  const invalid = issues.some(Boolean) || names.length !== rows.length;
  const review = invalid
    ? null
    : tier
      ? planner.propose(tier)
      : planner.review(menus);

  const update = (next: Fields, choice?: typeof tier) => {
    setTier(choice);
    setRows(next);
    setError("");
    onDirtyChange?.(isDirty(next));
  };
  const change = (index: number, edit: Partial<Fields[number]>) => {
    update(rows.map((r, i) => (index === i ? { ...r, ...edit } : r)));
  };
  async function preview() {
    if (!dirty || busy || invalid) return;
    setPending(true);
    setError("");
    try {
      await onPreview({ ...plan, streets: menus });
    } catch (e) {
      setError(e instanceof Error ? e.message : "预检失败，请调整草稿后重试。");
    } finally {
      setPending(false);
    }
  }
  return (
    <section className="rl-agent-tree" aria-label="行动树">
      <div className="rl-tree-board">
        <Board cards={plan.board} small />
        <span>
          底池 {plan.potBb} bb
          <br />
          有效后手 {plan.stackBb} bb
        </span>
      </div>
      <div className="rl-tree-tiers" role="group" aria-label="推荐行动树">
        {tiers.map(([value, label, title]) => (
          <button
            key={value}
            type="button"
            disabled={busy}
            title={title}
            aria-pressed={value === tier}
            onClick={() =>
              update(fields(planner.propose(value).streets), value)
            }
          >
            {label}
          </button>
        ))}
      </div>
      <div className="rl-tree-row rl-tutor-muted" aria-hidden="true">
        <span>街道</span>
        <span>OOP %</span>
        <span>IP %</span>
        <span>双方加注</span>
        <span>上限</span>
      </div>
      {rows.map((row, i) => (
        <div key={i}>
          <div className="rl-tree-row">
            <strong>{names[i]}</strong>
            {(["oop", "ip", "raises"] as const).map((field, j) => {
              const off = field === "raises" && !row.cap;
              const text = off ? "" : row[field];
              return (
                <textarea
                  key={field}
                  aria-label={
                    names[i] + " " + ["OOP 下注", "IP 下注", "加注尺度"][j]
                  }
                  disabled={busy || off}
                  maxLength={160}
                  rows={Math.max(1, Math.ceil(text.length / 8))}
                  spellCheck={false}
                  placeholder={
                    off ? "关闭" : field === "raises" ? "2.5x" : "过牌"
                  }
                  value={text}
                  onChange={(e) =>
                    change(i, { [field]: e.currentTarget.value })
                  }
                />
              );
            })}
            <select
              aria-label={names[i] + " 加注上限"}
              disabled={busy}
              value={row.cap}
              onChange={(e) => {
                const cap = Number(e.currentTarget.value);
                change(i, {
                  cap,
                  raises: cap && !row.raises ? "2.5x" : row.raises,
                });
              }}
            >
              {[0, 1, 2, 3, 4].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>
          {issues[i] && (
            <div role="alert">
              {names[i]} · {issues[i]}
            </div>
          )}
        </div>
      ))}
      {names.length !== rows.length && (
        <div role="alert">街数与公共牌不符，请选推荐档补齐。</div>
      )}
      <div className="rl-tutor-muted">
        首注填底池百分数，留空只过牌。加注可填 2.5x、60% 或
        jam，逗号分隔。上限不含首注。
      </div>
      {review && (
        <>
          {tier && <div>{review.reasons[0]}</div>}
          <details>
            <summary>建树依据 · SPR 与打光路线</summary>
            <ul>
              {review.reasons.slice(tier ? 1 : 0).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </details>
          {review.warnings.length === 1 && (
            <div className="rl-tree-warnings">
              需核对 · {review.warnings[0]}
            </div>
          )}
          {review.warnings.length > 1 && (
            <details className="rl-tree-warnings">
              <summary>
                需核对 {review.warnings.length} 项 · {review.warnings[0]}
              </summary>
              <ul>
                {review.warnings.slice(1).map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
      {dirty && (
        <>
          <strong role="status">未提交草稿 · 原预检成本不适用</strong>
          <div className="rl-tutor-row">
            <button
              type="button"
              disabled={busy}
              onClick={() => update(original)}
            >
              还原方案
            </button>
            <button
              type="button"
              className="rl-tutor-primary"
              disabled={busy || invalid}
              onClick={() => void preview()}
            >
              {pending ? "预检中…" : "重新预检"}
            </button>
          </div>
        </>
      )}
      {error && <div role="alert">{error}</div>}
    </section>
  );
}
