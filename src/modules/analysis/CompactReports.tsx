import { useEffect, useState } from "react";
import { ComboCards } from "../../shared/ui";
import type { OfflineTurnRow } from "../../../contracts/solver/offline-turn-source";
import type { TurnPath } from "../../../contracts/solver/turn";
import { actionLabel } from "./action-label";
import { actionPaint } from "./action-colors";
import { ChanceReport } from "./ChanceReport";
import type { ChanceReportRow, ChanceReportView } from "./chance-report";
import { actionComposition, comboKey } from "./workbench-data";

type Deal = {
  card: string;
  probability: number | null;
  ev: (number | null)[];
  eq: (number | null)[];
  actions: string[];
  frequencies: (number | null)[] | null;
};
type Contribution = {
  action: number;
  ev: number;
  probability: number;
  outcome: "fold" | "showdown" | "opponentFold";
};
type Result = {
  key: string;
  path: string;
  seat: number | null;
  combo: string | null;
} & (
  | { cards: Deal[]; parts?: never }
  | { cards?: never; parts: Contribution[]; totalEv: number; nodeEv: number }
);

const pct = (v: number | null) =>
  v == null ? "—" : (v * 100).toFixed(2) + "%";
const bb = (v: number | null) => (v == null ? "—" : v.toFixed(3));
const outcome = {
  fold: ["本方弃牌", "#6995d4"],
  opponentFold: ["对手弃牌", "#ed7956"],
  showdown: ["摊牌", "#109786"],
};
const combosPerPage = 16;

type Position = { id: string; path: string };
function useCompactReport(
  { id, path }: Position,
  detail?: { seat: number; combo?: string },
  enabled = true,
) {
  const report = detail?.combo
    ? "contributions"
    : detail
      ? "range-contributions"
      : "chance";
  const combo = detail?.combo ?? null;
  const seat = detail?.seat ?? null;
  const params = new URLSearchParams({
    profile: "solutions",
    board: id,
    path,
    report,
  });
  if (detail) {
    params.set("player", String(detail.seat));
    if (detail.combo) params.set("combo", detail.combo);
  }
  const query = params.toString();
  const [response, setResponse] = useState<{
    query: string;
    value?: Result;
    error?: string;
  }>();
  const current = enabled && response?.query === query ? response : undefined;

  useEffect(() => {
    if (!enabled || current) return;
    const abort = new AbortController();
    void fetch("/api/analysis/offline-turn?" + query, {
      signal: abort.signal,
      cache: "no-store",
    })
      .then(async (r) => {
        if (!r.ok)
          throw Error(
            report === "chance"
              ? "无法读取当前节点的发牌报告。"
              : report === "range-contributions"
                ? "暂时无法完成全量终局分类，请重试或查看更深的节点。"
                : "无法读取该组合的 EV 构成。",
          );
        const value: Result = await r.json();
        if (
          value.key !== id ||
          value.path !== path ||
          value.seat !== seat ||
          value.combo !== combo ||
          (report === "chance"
            ? !Array.isArray(value.cards)
            : !Array.isArray(value.parts))
        )
          throw Error("报告与当前研究节点不匹配，请重读。");
        if (!abort.signal.aborted) setResponse({ query, value });
      })
      .catch((error) => {
        if (!abort.signal.aborted)
          setResponse({
            query,
            error: error instanceof Error ? error.message : "读取报告失败。",
          });
      });
    return () => abort.abort();
  }, [query, enabled, report, id, path, seat, combo, current]);

  return { ...current, retry: () => setResponse(undefined) };
}

function chartAction(action: string) {
  const [verb, amount] = action.split(":");
  const known = {
    check: "Check",
    fold: "Fold",
    call: "Call",
    "bet-to": "Bet",
    "raise-to": "Raise",
  }[verb];
  return known ? (amount ? known + "(" + amount + ")" : known) : action;
}

export function CompactChanceReport({
  id,
  path,
  steps,
  deal,
  onClose,
}: Position & {
  steps: TurnPath;
  deal: (card: string) => void;
  onClose: () => void;
}) {
  const response = useCompactReport({ id, path });
  const [view, setView] = useState<ChanceReportView>({
    path: steps,
    labels: [],
    sort: "card",
    descending: false,
  });
  if (!response?.value?.cards)
    return (
      <div className="hu-empty" role={response?.error ? "alert" : "status"}>
        {response?.error || "读取当前发牌节点的报告…"}
      </div>
    );
  const rows: ChanceReportRow[] = response.value.cards.map((card) => ({
    card: card.card,
    probability: card.probability,
    status:
      card.probability === null
        ? "发牌概率未知"
        : card.probability === 0
          ? "零发牌概率"
          : "已查询",
    ev0: card.ev[0] ?? null,
    ev1: card.ev[1] ?? null,
    eq0: card.eq[0] ?? null,
    eq1: card.eq[1] ?? null,
    actions: card.actions.map((action, index) => ({
      action: chartAction(action),
      frequency: card.frequencies?.[index] ?? null,
    })),
  }));
  return (
    <ChanceReport
      fixed={{ identity: id, rows }}
      view={view}
      initialMode="chart"
      showOrigin={false}
      onView={(next) => (next ? setView(next) : onClose())}
      onNavigate={(next) => {
        const last = next.at(-1);
        if (last?.kind === "deal") deal(last.card);
      }}
    />
  );
}

function rangeAction(rows: OfflineTurnRow[], index: number) {
  const { totalMass, selectedMass } = actionComposition(rows, [index]);
  if (
    totalMass === null ||
    Math.abs(totalMass - 1) > 1e-6 ||
    selectedMass === null
  )
    return { frequency: null, contribution: null };
  let contribution: number | null = 0;
  for (const row of rows) {
    const weight =
      (row.conditionalProbability ?? 0) * (row.allocation?.[index] ?? 0);
    if (!weight) continue;
    const ev = row.actionEvBb?.[index];
    if (ev == null || !Number.isFinite(ev)) {
      contribution = null;
      break;
    }
    contribution += weight * ev;
  }
  return { frequency: selectedMass / totalMass, contribution };
}

const outcomeOrder = ["showdown", "fold", "opponentFold"] as const;

function OutcomeLabel({ kind }: { kind: Contribution["outcome"] }) {
  return (
    <>
      <i style={{ background: outcome[kind][1] }} />
      {outcome[kind][0]}
    </>
  );
}

function ContributionTable({
  parts,
  actions,
  label,
}: {
  parts: Contribution[];
  actions: string[];
  label: string;
}) {
  return (
    <table aria-label={label}>
      <thead>
        <tr>
          <th>首个行动</th>
          <th>终局来源</th>
          <th>概率</th>
          <th>EV 贡献 · bb</th>
        </tr>
      </thead>
      <tbody>
        {parts
          .slice()
          .sort(
            (a, b) =>
              a.action - b.action ||
              outcomeOrder.indexOf(a.outcome) - outcomeOrder.indexOf(b.outcome),
          )
          .map((row) => (
            <tr key={row.action + row.outcome}>
              <td>{actionLabel(actions[row.action])}</td>
              <td>
                <OutcomeLabel kind={row.outcome} />
              </td>
              <td>{pct(row.probability)}</td>
              <td>{bb(row.ev)}</td>
            </tr>
          ))}
      </tbody>
    </table>
  );
}

function RangeOutcomes({
  parts,
  actions,
}: {
  parts: Contribution[];
  actions: string[];
}) {
  const byAction = actions.flatMap((_, action) =>
    outcomeOrder.map(
      (outcome) =>
        parts.find((part) => part.action === action && part.outcome === outcome) ??
        { action, outcome, probability: 0, ev: 0 },
    ),
  );
  return (
    <>
      <table aria-label="全量 EV 终局分类">
        <thead>
          <tr>
            <th>终局来源</th>
            <th>范围概率</th>
            <th>EV 贡献 · bb</th>
          </tr>
        </thead>
        <tbody>
          {outcomeOrder.map((kind) => {
            const matches = parts.filter((part) => part.outcome === kind);
            return (
              <tr key={kind}>
                <th scope="row">
                  <OutcomeLabel kind={kind} />
                </th>
                <td>
                  {pct(
                    matches.reduce((sum, part) => sum + part.probability, 0),
                  )}
                </td>
                <td>{bb(matches.reduce((sum, part) => sum + part.ev, 0))}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <ContributionTable
        parts={byAction}
        actions={actions}
        label="全量 EV 按行动及终局展开"
      />
    </>
  );
}

export function CompactEvReport({
  id,
  path,
  seat,
  rows,
  actions,
  nodeEv,
  focused,
  inspect,
}: Position & {
  seat: number;
  rows: OfflineTurnRow[];
  actions: string[];
  nodeEv: number | null;
  focused?: string;
  inspect: (combo: string) => void;
}) {
  const [combo, setCombo] = useState("");
  const [offset, setOffset] = useState(0);
  const [showOutcomes, setShowOutcomes] = useState(false);
  const choices = rows
    .filter((row) => row.availability === "available")
    .sort(
      (a, b) =>
        (b.conditionalProbability ?? 0) - (a.conditionalProbability ?? 0),
    );
  const current = choices.find((row) => row.combo === combo);
  const response = useCompactReport(
    { id, path },
    current ? { seat, combo: current.combo } : undefined,
    !!current,
  );
  const result = response?.value?.parts ? response.value : undefined;
  const range = useCompactReport(
    { id, path },
    { seat },
    !current && showOutcomes,
  );
  const focusedCombo =
    focused && choices.find((row) => comboKey(row.combo) === comboKey(focused));
  const choose = (next: string) => {
    setCombo(next);
    if (next) inspect(next);
  };
  if (!choices.length)
    return <div className="hu-empty">当前范围无可达组合</div>;
  const end = Math.min(offset + combosPerPage, choices.length);
  return (
    <section className="cs-analysis" aria-label="EV 构成">
      <div className="cs-row">
        <strong>
          {seat ? "IP" : "OOP"} · {current ? "组合 EV 构成" : "全量 EV 构成"}
        </strong>
        {current && (
          <button type="button" onClick={() => choose("")}>
            返回全量
          </button>
        )}
        {!current && focusedCombo && (
          <button type="button" onClick={() => choose(focusedCombo.combo)}>
            展开选中组合 <ComboCards combo={focusedCombo.combo} />
          </button>
        )}
        <select
          aria-label="选择归因组合"
          value={current?.combo ?? ""}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="">全部组合</option>
          {choices.map((row) => (
            <option key={row.combo}>{row.combo}</option>
          ))}
        </select>
      </div>
      {!current ? (
        <>
          <p>
            {choices.length} 个可达组合 · 范围 EV {bb(nodeEv)} bb
          </p>
          <table aria-label="全量范围按行动贡献">
            <thead>
              <tr>
                <th>首个行动</th>
                <th>范围频率</th>
                <th>EV 贡献 · bb</th>
              </tr>
            </thead>
            <tbody>
              {actions.map((action, index) => {
                const row = rangeAction(rows, index);
                return (
                  <tr key={action}>
                    <th scope="row">
                      <i style={{ background: actionPaint(action, actions) }} />
                      {actionLabel(action)}
                    </th>
                    <td>{pct(row.frequency)}</td>
                    <td>{bb(row.contribution)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <button
            type="button"
            className="cs-ev-outcomes"
            aria-expanded={showOutcomes}
            onClick={() => setShowOutcomes(!showOutcomes)}
          >
            {showOutcomes ? "收起全量 EV 分类" : "展开全量 EV 分类"}
          </button>
          {showOutcomes &&
            (range.value?.parts ? (
              <RangeOutcomes parts={range.value.parts} actions={actions} />
            ) : range.error ? (
              <p role="alert">
                {range.error}{" "}
                <button type="button" onClick={range.retry}>
                  重试
                </button>
              </p>
            ) : (
              <p role="status">正在汇总全部可达组合的终局来源…</p>
            ))}
          {choices.length > combosPerPage && (
            <div className="cs-row cs-ev-pages" aria-label="组合翻页">
              <span>
                组合 {offset + 1}–{end} / {choices.length}
              </span>
              <button
                type="button"
                disabled={!offset}
                onClick={() => setOffset(offset - combosPerPage)}
              >
                上一页
              </button>
              <button
                type="button"
                disabled={end >= choices.length}
                onClick={() => setOffset(end)}
              >
                下一页
              </button>
            </div>
          )}
          <table aria-label="全量组合 EV">
            <thead>
              <tr>
                <th>组合</th>
                <th>范围占比</th>
                <th>节点 EV · bb</th>
                <th>明细</th>
              </tr>
            </thead>
            <tbody>
              {choices.slice(offset, end).map((row) => (
                <tr key={row.combo}>
                  <td>
                    <ComboCards combo={row.combo} />
                  </td>
                  <td>{pct(row.conditionalProbability)}</td>
                  <td>{bb(row.evBb)}</td>
                  <td>
                    <button
                      type="button"
                      aria-label={`展开 ${row.combo}`}
                      onClick={() => choose(row.combo)}
                    >
                      展开
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : (
        <>
          <p>
            <ComboCards combo={current.combo} />{" "}
            {result && (
              <>
                总贡献 {bb(result.totalEv)} bb · 节点 EV {bb(result.nodeEv)} bb
              </>
            )}
          </p>
          {!result && (
            <p role={response?.error ? "alert" : "status"}>
              {response?.error || "读取组合 EV 构成…"}
            </p>
          )}
          {result && (
            <ContributionTable
              parts={result.parts}
              actions={actions}
              label="组合 EV 终局明细"
            />
          )}
        </>
      )}
    </section>
  );
}
