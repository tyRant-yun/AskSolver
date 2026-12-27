import { useEffect, useRef, useState } from "react";
import type {
  ContributionSheet,
  EVReportRequest,
} from "../../../contracts/research-contributions";
import { useProductLocale } from "../../i18n/product-locale";
import type { Focus } from "./research-focus";
import { readContribution } from "./agent-client";
import { CardText } from "./AgentCards";
import { agentActionLabel } from "./agent-action-label";
import { resultFrequency } from "./coach-display";
import "./coach-contributions.css";

const signed = (n: number) =>
  (n > 0 ? "+" : "") + Number(n.toPrecision(7)) + " bb";
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

export function Contributions({ sheet: s }: { sheet: ContributionSheet }) {
  const { locale } = useProductLocale(),
    t = (a: string, b: string) => (locale === "en" ? b : a);
  const [selected, choose] = useState<number>();
  const rows =
    selected == null ? s.parts : s.parts.filter((p) => p.action === selected);
  const names = {
    fold: t("本方弃牌", "Our fold"),
    opponentFold: t("对手弃牌", "Opponent fold"),
    showdown: t("摊牌", "Showdown"),
  };
  return (
    <section
      className="rl-contribution"
      data-ev-sheet={s.combo ? "combo" : "range"}
    >
      <header>
        <b>
          {s.seat ? "IP" : "OOP"} ·{" "}
          {s.combo ? (
            <CardText text={s.combo} />
          ) : (
            t("到达范围", "Reached range")
          )}
        </b>
        <strong data-copy-evidence>
          {t("EV 合计", "Total EV")} {signed(s.totalEv)}
        </strong>
      </header>
      <small>
        {s.fixed
          ? t(
              "按原档固定策略评估，未重新求解。",
              "Evaluated at the archived policy, without re-solving.",
            )
          : t("原档读数。", "Archived readings.")}
        {t(
          "按首个动作及最终结果拆分，已加权。",
          "Weighted by first action and final outcome.",
        )}
      </small>
      <div role="group" aria-label={t("筛选首个动作", "Filter first action")}>
        <button
          type="button"
          aria-pressed={selected === undefined}
          onClick={() => choose(undefined)}
        >
          {t("全部", "All")}
        </button>
        {s.actions.map((a, i) => (
          <button
            type="button"
            key={a}
            data-ev-action={i}
            aria-pressed={selected === i}
            onClick={() => choose(i)}
          >
            {agentActionLabel(a)}
          </button>
        ))}
      </div>
      <table>
        <thead>
          <tr>
            <th>{t("首个动作", "Action")}</th>
            <th>{t("终局", "Outcome")}</th>
            <th>{t("概率", "Probability")}</th>
            <th>{t("贡献 (bb)", "EV (bb)")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.action + "-" + r.outcome} data-copy-evidence>
              <th scope="row">{agentActionLabel(s.actions[r.action])}</th>
              <td>{names[r.outcome]}</td>
              <td>{resultFrequency(r.probability)}</td>
              <td title={String(r.ev) + " bb"}>
                {r.ev > 0 ? "+" : ""}
                {Number(r.ev.toPrecision(6))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {selected !== undefined && (
        <div data-ev-subtotal aria-live="polite">
          {t("该动作频率 ", "Action frequency ")}
          {resultFrequency(s.weights[selected])} ·{" "}
          {t("加权贡献 ", "Weighted contribution ")}
          {signed(sum(rows.map((p) => p.ev)))}
        </div>
      )}
      <small>
        {t(
          "筛选保持原分母。贡献已包含动作频率，不能当作动作 EV。摊牌概率包括输赢与平分。",
          "Filtering keeps the original denominator. Contributions include action frequency and differ from action EV. Showdowns include wins, losses and ties.",
        )}
      </small>
      <details>
        <summary>{t("核对来源", "Check source")}</summary>
        <CardText text={s.board.join(" ")} />
        <div>
          {t("档案", "Study")} {s.key.slice(6)}
        </div>
        <div>
          {t("行动与发牌", "Actions and deals")}{" "}
          {JSON.stringify(s.physicalPath)}
        </div>
        <div>
          {t("读者路径", "Reader path")} {s.path || t("根", "Root")} ·{" "}
          {t("原值", "Reference")} {signed(s.nodeEv)}
        </div>
      </details>
    </section>
  );
}

export function LocalContributions({
  focus,
  board,
  validCombo,
}: {
  focus: Focus;
  board: string[];
  validCombo: boolean;
}) {
  const { locale } = useProductLocale(),
    t = (a: string, b: string) => (locale === "en" ? b : a);
  const [sheet, show] = useState<ContributionSheet>();
  const [loading, load] = useState(false);
  const [error, report] = useState("");
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => current.current?.abort(), []);
  function stop() {
    current.current?.abort();
    current.current = null;
    load(false);
  }
  async function request(subject: EVReportRequest["subject"]) {
    if (current.current) return;
    const c = new AbortController();
    current.current = c;
    load(true);
    report("");
    show(undefined);
    try {
      const sheet = await readContribution(
        { action: "read-contributions", focus, board, subject },
        c.signal,
      );
      if (!c.signal.aborted) show(sheet);
    } catch (e) {
      if (!c.signal.aborted)
        report(
          e instanceof Error
            ? e.message
            : t("构成未核实。", "Could not verify EV contributions."),
        );
    } finally {
      if (current.current === c) stop();
    }
  }
  return (
    <section data-read-ev>
      <div className="rl-tutor-row">
        {validCombo && (
          <button
            type="button"
            data-read-ev-combo
            disabled={loading}
            onClick={() => void request("combo")}
          >
            {t("这手 EV 构成", "Hand EV breakdown")}
          </button>
        )}
        <button
          type="button"
          data-read-ev-range
          disabled={loading}
          onClick={() => void request("range")}
        >
          {t("全范围 EV 构成", "Range EV breakdown")}
        </button>
        {loading ? (
          <button type="button" onClick={stop}>
            {t("停止", "Stop")}
          </button>
        ) : sheet ? (
          <button type="button" onClick={() => show(undefined)}>
            {t("收起", "Close")}
          </button>
        ) : null}
      </div>
      {loading ? (
        <small role="status">
          {t("正在本机核对分项…", "Checking contributions locally…")}
        </small>
      ) : error ? (
        <small role="alert">{error}</small>
      ) : sheet ? (
        <Contributions sheet={sheet} />
      ) : (
        <small>
          {t(
            "仅在本机读取，不发送给模型。",
            "Reads locally. Nothing is sent to the model.",
          )}
        </small>
      )}
    </section>
  );
}
