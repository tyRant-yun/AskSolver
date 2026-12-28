import { useEffect, useRef, useState } from "react";
import type {
  ContributionSheet,
  EVReportRequest,
} from "../../../contracts/research-contributions";
import { closeReportEv } from "../../../contracts/research-contributions";
import type { Visual } from "../../../contracts/research-agent";
import { useProductLocale } from "../../i18n/product-locale";
import type { Focus } from "./research-focus";
import { readContribution } from "./agent-client";
import { CardText } from "./AgentCards";
import { agentActionLabel } from "./agent-action-label";
import { resultEv, resultFrequency } from "./coach-display";
import "./coach-contributions.css";

const signed = (n: number) =>
  (n > 0 ? "+" : "") + Number(n.toPrecision(7)) + " bb";
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const displayBb = (n: number) => (n > 0 ? "+" : "") + resultEv(n, 3, " bb");
function outcomeNames(en: boolean) {
  return {
    fold: en ? "Our fold" : "本方弃牌",
    opponentFold: en ? "Opponent fold" : "对手弃牌",
    showdown: en ? "Showdown" : "摊牌",
  };
}

// Audit only a single bound physical hand. A reached-range subtotal divided
// by the action frequency conditions on the hands that took that action,
// and cannot be compared with a fixed action applied to the entire range.
export function actionCheck(
  s: ContributionSheet,
  index: number,
  actual?: number | null,
) {
  const p = s.weights[index];
  const rows = s.parts.filter((row) => row.action === index);
  if (
    !s.combo ||
    !(p > 0) ||
    p > 1 ||
    !rows.length ||
    actual == null ||
    !Number.isFinite(actual)
  )
    return;
  const weighted = sum(rows.map((row) => row.ev));
  if (!closeReportEv(weighted / p, actual)) return;
  return { weighted, p, actual };
}

export function HandEvCheck({ visuals, question = "" }: { visuals: Visual[]; question?:string }) {
  const { locale } = useProductLocale();
  const hands = visuals.filter((v) => v.kind === "strategy" && v.contributions);
  const v = hands[0];
  if (hands.length !== 1 || v?.kind !== "strategy" || !v.contributions)
    return null;
  const s = v.contributions;
  // Only condition a rare branch on its own mass when its action EV
  // reconciles. Never divide a range subtotal by the group's action rate.
  const asksCall = /跟注|跟进|跟了|跟完|跟这|跟要|跟的|跟下|\bcall(?:ing)?\b/iu.test(question)
    && s.actions.includes("call");
  const i = asksCall ? s.actions.indexOf("call") : s.weights.findIndex((p) => p > 0.5);
  const rows = s.parts.filter((row) => row.action === i);
  const actual = v.actionEv?.[i];
  const audit = actionCheck(s, i, actual);
  if (
    !s.combo ||
    (asksCall && !audit) ||
    !rows.length ||
    s.weights[i] > 1 ||
    v.ev == null ||
    !closeReportEv(v.ev, s.nodeEv)
  )
    return null;
  const t = (zh: string, en: string) => (locale === "en" ? en : zh);
  const names = outcomeNames(locale === "en");
  return (
    <div className="rl-answer-support" data-ev-check data-copy-prose>
      <b>
        {s.seat ? "IP" : "OOP"} · <CardText text={s.combo} /> ·{" "}
        <CardText text={s.board.join(" ")} /> ·{" "}
        {t("整手策略 EV", "Hand strategy EV")} {displayBb(v.ev)}
      </b>
      <div>
        {asksCall ? t("每次跟注的 EV 构成", "EV per call") : t("最常走的分支", "Most frequent line")} ·{" "}
        {agentActionLabel(s.actions[i])} ·{" "}
        {rows
          .map((row) => names[row.outcome] + " " + (asksCall ? displayBb(row.ev / s.weights[i]) : signed(row.ev)))
          .join(" · ")}
      </div>
      {asksCall && audit ? <div>
        {t("跟注频率", "Call frequency")} {resultFrequency(audit.p,audit.p < 0.001 ? 4 : undefined)} · {t("跟注 EV", "Call EV")} {displayBb(audit.actual)}
      </div> : <div>
        {t("加权贡献", "Weighted contribution")}{" "}
        {displayBb(sum(rows.map((r) => r.ev)))}
        {audit ? (
          <>
            {" "}
            ÷ {resultFrequency(audit.p)} ≈ {t("动作 EV", "Action EV")}{" "}
            {displayBb(audit.actual)}
          </>
        ) : (
          <>
            {" "}
            · {resultFrequency(s.weights[i])} ·{" "}
            {actual == null
              ? t(
                  "没有动作 EV 读数，无法复核。",
                  "No action EV reading to cross-check.",
                )
              : t(
                  "贡献与动作 EV 读数不符，需复查。",
                  "Contributions disagree with the action EV. Recheck the source.",
                )}
          </>
        )}
      </div>}
      {s.fixed &&
        t(
          "按原档固定策略评估，未重新求解。",
          "Fixed-policy evaluation of the archive, without re-solving. ",
        )}
      {rows.some((row) => row.outcome === "showdown" && row.probability > 0) &&
        t(
          "这里统计该动作后的所有摊牌。「未新增投入摊牌」按后续投入分，口径不同。",
          "This counts all showdowns after that action. The no-further-investment bucket groups by later investment instead.",
        )}
    </div>
  );
}

export function Contributions({
  sheet: s,
  actionEv,
}: {
  sheet: ContributionSheet;
  actionEv?: (number | null)[] | null;
}) {
  const { locale } = useProductLocale(),
    t = (a: string, b: string) => (locale === "en" ? b : a);
  const [selected, choose] = useState<number>();
  const rows =
    selected == null ? s.parts : s.parts.filter((p) => p.action === selected);
  const names = outcomeNames(locale === "en");
  const audit =
    selected === undefined
      ? undefined
      : actionCheck(s, selected, actionEv?.[selected]);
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
            <th>{t("联合概率", "Joint probability")}</th>
            <th>{t("贡献 (bb)", "Contribution (bb)")}</th>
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
          {audit && (
            <>
              {" "}
              ÷ {resultFrequency(audit.p)} ≈ {t("动作 EV", "Action EV")}{" "}
              {displayBb(audit.actual)}
            </>
          )}
        </div>
      )}
      <small>
        {t(
          "筛选保留原分母。每行是同时走这个动作、到这个终局的概率。摊牌含输、赢和平分，不能当胜率。贡献已乘动作频率。",
          "Filtering keeps the original denominator. Each row counts taking the action and reaching that outcome together. Showdowns include wins, losses and ties. Contributions already include action frequency.",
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
