import { useEffect, useRef, useState } from "react";
import { Board } from "../../shared/ui";
import { gameCall } from "./client";
import type {
  PracticeQuality,
  PracticeStudyPage,
  PracticeStudyPreview,
} from "./practice";
import s from "./PracticeSpot.module.css";

export function qualityText(q: PracticeQuality, en: boolean) {
  if (q.state === "unknown")
    return en ? "Quality unknown · ungraded" : "质量未知 · 不评分";
  const state =
    q.state === "met"
      ? en
        ? "Target met"
        : "已达目标"
      : en
        ? "Below target · ungraded"
        : "未达目标 · 不评分";
  const source =
    q.basis === "physical"
      ? en
        ? "Physical"
        : "物理策略"
      : en
        ? "Training"
        : "训练";
  return (
    state +
    " · " +
    source +
    " " +
    Number(q.actualPct.toPrecision(5)) +
    "% / " +
    Number(q.targetPct.toPrecision(5)) +
    "%" +
    (en ? " of pot" : " 底池")
  );
}

export function PracticeStudyPicker({
  en,
  value,
  onChange,
}: {
  en: boolean;
  value?: PracticeStudyPreview;
  onChange: (p: PracticeStudyPreview | undefined) => void;
}) {
  const [offset, setOffset] = useState(0),
    [refresh, setRefresh] = useState(0);
  const [page, setPage] = useState<PracticeStudyPage>();
  const [query, setQuery] = useState(""),
    [selected, setSelected] = useState(""),
    [error, setError] = useState("");
  const token = useRef(0),
    limit = 40;
  const t = (zh: string, english: string) => (en ? english : zh);
  useEffect(() => {
    const generation = ++token.current;
    setSelected("");
    onChange(undefined);
    setPage(undefined);
    setQuery("");
    setError("");
    void gameCall<PracticeStudyPage>("game_practice_studies", { offset, limit })
      .then((p) => {
        if (token.current === generation) setPage(p);
      })
      .catch(() => {
        if (token.current === generation)
          setError(en ? "Could not read the library." : "未能读取研究库");
      });
    return () => {
      token.current++;
    };
  }, [offset, refresh, onChange, en]);
  function select(studyId: string) {
    const generation = ++token.current;
    setError("");
    setSelected(studyId);
    onChange(undefined);
    if (!studyId) return;
    void gameCall<PracticeStudyPreview>("game_practice_preview", { studyId })
      .then((v) => {
        if (v.root.study?.studyId !== studyId) throw Error("档案已变更");
        if (token.current === generation) onChange(v);
      })
      .catch((cause) => {
        if (token.current === generation)
          setError(
            !en && cause instanceof Error
              ? cause.message
              : "This study lacks a complete physical policy or verified root.",
          );
      });
  }
  const visible = page?.entries.filter((e) =>
    [e.title, e.board.join(""), e.studyId].some((v) =>
      v.toLowerCase().includes(query.trim().toLowerCase()),
    ),
  );
  const root = value?.root;
  return (
    <section className={s.study} aria-label={t("研究选择", "Study selection")}>
      <div className={s.search}>
        <input
          type="search"
          aria-label={t("查找本页研究", "Search this page")}
          value={query}
          placeholder={t("名称、公共牌或摘要", "Title, board or digest")}
          onChange={(e) => {
            setQuery(e.target.value);
            select("");
          }}
        />
        <button
          type="button"
          disabled={offset === 0}
          onClick={() => setOffset((n) => Math.max(0, n - limit))}
        >
          {t("上页", "Previous")}
        </button>
        <span>
          {page?.total
            ? 1 +
              Math.floor(offset / limit) +
              " / " +
              Math.ceil(page.total / limit)
            : "—"}
        </span>
        <button
          type="button"
          disabled={!page || offset + limit >= page.total}
          onClick={() => setOffset((n) => n + limit)}
        >
          {t("下页", "Next")}
        </button>
        <button
          type="button"
          onClick={() => {
            setRefresh((v) => v + 1);
            setOffset(0);
          }}
        >
          {t("刷新", "Refresh")}
        </button>
      </div>
      <label>
        {t("选择已有研究", "Choose a study")}
        <select
          value={selected}
          onChange={(e) => select(e.target.value)}
          disabled={!visible?.length}
        >
          <option value="">
            {!page
              ? t("正在读取…", "Loading…")
              : page.total === 0
                ? t("本机还没有研究", "No studies saved on this device")
                : !visible?.length
                  ? t("本页无匹配研究", "No matches on this page")
                  : t(
                      "选择完整物理策略档",
                      "Select a complete physical strategy",
                    )}
          </option>
          {visible?.map((e) => (
            <option key={e.studyId} disabled={!e.supported} value={e.studyId}>
              {e.title +
                " · " +
                e.board.join(" ") +
                " · " +
                e.studyId.slice(0, 10) +
                (!e.supported
                  ? t(" · 不支持此来源", " · unsupported source")
                  : "")}
            </option>
          ))}
        </select>
      </label>
      <div className={s.summary} role="status">
        {error ? (
          <span data-error="true">{error}</span>
        ) : root && value ? (
          <>
            <div>
              <Board cards={root.board} small />
              <strong>
                {t("底池", "Pot")} {root.potCbb / 100} bb
              </strong>
              <span>
                {t("最小下注", "Min bet")} {root.minBetCbb / 100} bb
              </span>
            </div>
            {root.ranges.map((w, i) => (
              <div key={i}>
                <b>{i ? "IP" : "OOP"}</b>
                <span>
                  {t("后手", "Stack")} {root.stacksCbb[i] / 100} bb
                </span>
                <span>
                  {Object.keys(w).length} {t("个物理组合", "physical combos")}
                </span>
                <span>
                  {t("加权", "Weighted")}{" "}
                  {Number(
                    Object.values(w)
                      .reduce((a, b) => a + b, 0)
                      .toFixed(5),
                  )}
                </span>
              </div>
            ))}
            <div>
              {qualityText(value.quality, en)} · {root.study?.rounds ?? "—"}{" "}
              {t("轮", "rounds")}
            </div>
            <code title={root.study?.studyId}>
              SHA-256 · {root.study?.studyId?.slice(0, 20)}
            </code>
          </>
        ) : selected ? (
          t("核对档案、范围和筹码…", "Verifying policy, ranges and stacks…")
        ) : (
          t(
            "请在研究工作台保存完整无损策略档。只含价值的旧档、子树和锁定实验仅供研究。",
            "Save a complete lossless strategy in Research. Legacy archives, subtrees and locks remain for study only.",
          )
        )}
      </div>
      <p className={s.note}>
        {t(
          "按原档当前组合的频率行动。树外尺度、零到达或档案失效会暂停，只有明确选择才切换近似对手。低质量档可练习，不计错误。",
          "Samples the exact hand strategy in this study. Off-tree sizes, zero reach or missing data pause play. Switching to an estimate is optional. Unverified results are ungraded.",
        )}
      </p>
    </section>
  );
}
