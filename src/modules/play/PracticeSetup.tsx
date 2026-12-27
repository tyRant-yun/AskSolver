import { DialogHost } from "../../shared/DialogPage";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useProductLocale } from "../../i18n/product-locale";
import { practiceStreet } from "../../i18n/practice-messages";
import { RangeStudioImport } from "../analysis/RangeStudioImport";
import { readRangeFile } from "../analysis/studio-analysis-source";
import type { PracticeRangeInput } from "../analysis/studio-practice-transfer";
import { Board } from "../../shared/ui";
import { gameCall } from "./client";
import {
  draftFromWeights,
  example,
  preparePractice,
  type PracticeDraft,
  type RangeEntry,
} from "./practice-draft";
import type { HandView } from "./domain";
import type {
  PracticeTuning,
  PracticeStudyPreview,
  PracticeSource,
} from "./practice";
import { practiceFromHistory } from "./history-study";
import type { HistorySeed } from "./history-record";
import type { StudyLaunch } from "./practice-links";
import { PracticeLineFields, lineIssue } from "./PracticeLineFields";
import {
  defaultTuning,
  tuningError,
  adjustable,
  opponentLabel,
  OpponentSettings,
  type Style,
} from "./PracticeOpponent";
import { PracticeStudyPicker } from "./PracticeStudyPicker";
import {
  ExperimentPicker,
  ExperimentSummary,
  type ExperimentChoice,
} from "./PracticeExperimentPicker";
import s from "./PracticeSpot.module.css";

const displayWeight = (n: number) =>
  n > 0 && n < 0.0001 ? n.toExponential(2) : String(+n.toFixed(4));

type Mode = "ranges" | "snapshot" | "study";
type SetupValues = {
  draft: PracticeDraft;
  seat: string;
  combo: string;
  seed: string;
  style: Style;
  tuning?: PracticeTuning;
};
function defaults(): SetupValues {
  return {
    draft: example,
    seat: "0",
    combo: "",
    seed: "",
    style: "balanced",
    tuning: defaultTuning("balanced"),
  };
}

export function PracticeSetup({
  initial,
  rangeInput,
  teaching,
  fromHistory,
  onClose,
  onStart,
}: {
  initial?: StudyLaunch;
  fromHistory?: { seed: HistorySeed; combo: string };
  teaching?: Extract<PracticeTuning, { kind: "teacher" }>;
  onClose: () => void;
  onStart: (hand: HandView) => void;
  rangeInput?: PracticeRangeInput;
}) {
  const { locale } = useProductLocale(),
    en = locale === "en",
    t = (zh: string, english: string) => (en ? english : zh);
  const dialog = useRef<HTMLDialogElement>(null),
    lock = useRef(false),
    reader = useRef(0);
  const [mode, setMode] = useState<Mode>(
    initial ? "study" : rangeInput ? "snapshot" : "ranges",
  );
  const [study, setStudy] = useState<PracticeStudyPreview>();
  const [choice, selectExperiment] = useState<ExperimentChoice>({ jobId: "" });
  const changeStudy = useCallback((next?: PracticeStudyPreview) => {
    setStudy(next);
    selectExperiment(
      next?.experiment
        ? {
            jobId: next.experiment.jobId,
            ref: next.experiment,
            changes: next.changes,
          }
        : { jobId: "" },
    );
    setError("");
  }, []);
  // Switch sources without carrying over an opponent, cards or stack settings.
  // The study picker re-verifies its own policy and experiment on each visit.
  const [values, setValues] = useState<Record<Mode, SetupValues>>(() => ({
    ranges: {
      ...defaults(),
      draft: fromHistory
        ? practiceFromHistory(fromHistory.seed)
        : teaching ? { ...example, randomFlop: true } : example,
      seat: String(fromHistory?.seed.hero ?? 0),
      combo: fromHistory?.combo ?? "",
      style: teaching ? "teacher" : "balanced",
      tuning: teaching ?? defaultTuning("balanced"),
    },
    snapshot: { ...defaults(), draft: { ...example, ...rangeInput } },
    study: { ...defaults(), seat: String(initial?.hero ?? 0) },
  }));
  const { draft, seat: freeSeat, combo, seed, style, tuning } = values[mode];
  function edit(change: Partial<SetupValues>) {
    setValues((v) => ({ ...v, [mode]: { ...v[mode], ...change } }));
    setError("");
  }
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [reading, setReading] = useState(false);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => {
      reader.current++;
      element.close();
    };
  }, []);
  const preview = useMemo(() => {
    try {
      if (mode === "study") return { data: undefined, issue: "" };
      return { data: preparePractice(draft, mode), issue: "" };
    } catch (cause) {
      return {
        data: undefined,
        issue: cause instanceof Error ? cause.message : "输入无效",
      };
    }
  }, [draft, mode]);
  const { data } = preview;
  const experiment = mode === "study" ? choice.ref : undefined;
  const hero = experiment ? String(1 - experiment.actor) : freeSeat;
  const fixed = combo.trim().replace(/\s/g, "");
  const selected: PracticeSource | undefined =
    mode === "study"
      ? study?.root.study
        ? {
            kind: "study",
            studyId: study.root.study.studyId,
            ...(experiment
              ? {
                  experiment: {
                    jobId: experiment.jobId,
                    evidenceSha256: experiment.evidenceSha256,
                  },
                }
              : {}),
          }
        : undefined
      : data?.source;
  const allowed =
    mode === "study"
      ? study?.root.ranges[Number(hero)]
      : data?.rows[Number(hero)]?.weights;
  const reason =
    mode === "study" && choice.jobId && !experiment
      ? choice.issue || t("核对已完成的偏差实验…", "Checking the experiment…")
      : !selected
        ? mode === "study"
          ? t("请选择已核对的研究", "Choose a verified study.")
          : lineIssue(preview.issue, en)
        : fixed &&
            (!/^(?:[2-9TJQKA][cdhs]){2}$/.test(fixed) ||
              fixed.slice(0, 2) === fixed.slice(2) ||
              hero === "random")
          ? t(
              "固定底牌需要两张不同的牌和固定位置",
              "Fix your seat and enter two distinct cards.",
            )
          : fixed &&
              !allowed?.[fixed] &&
              !allowed?.[fixed.slice(2) + fixed.slice(0, 2)]
            ? t(
                "固定底牌不在本席有效范围内",
                "Your hand is outside the live range.",
              )
            : mode === "study"
              ? ""
              : tuningError(
                  tuning,
                  Math.max(1, (data?.board.length ?? 3) - 2),
                  en,
                );
  function update(change: Partial<PracticeDraft>) {
    setValues((v) => ({
      ...v,
      [mode]: { ...v[mode], draft: { ...v[mode].draft, ...change } },
    }));
    setError("");
  }
  function switchMode(next: typeof mode) {
    reader.current++;
    setReading(false);
    setError("");
    if (next !== mode) changeStudy();
    setMode(next);
  }
  function changeRange(side: 0 | 1, change: Partial<RangeEntry>) {
    const ranges: [RangeEntry, RangeEntry] = [...draft.ranges];
    ranges[side] = { ...ranges[side], ...change };
    update({ ranges });
  }
  async function loadPair(file: File) {
    const seq = ++reader.current;
    update({ snapshot: undefined });
    setReading(true);
    try {
      if (file.size > 512 * 1024) throw Error("range-snapshot-size");
      const { json, board } = await readRangeFile(await file.text());
      if (seq === reader.current)
        update({
          snapshot: json,
          ...(board && { board: board.join(" "), randomFlop: false }),
        });
    } catch {
      if (seq === reader.current)
        setError(
          t(
            "无法读取双席快照，请核对版本、翻前行动和权重",
            "Check snapshot version, preflop actions and weights.",
          ),
        );
    } finally {
      if (seq === reader.current) setReading(false);
    }
  }
  async function start() {
    if (!selected || reason || lock.current || reading) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await gameCall<HandView>("game_practice_start", {
        source: selected,
        hero: hero === "random" ? hero : Number(hero),
        opponent: mode === "study" ? "policy" : style,
        ...(mode !== "study" &&
        tuning &&
        (tuning.kind !== "balanced" || tuning.search)
          ? { tuning }
          : {}),
        ...(fixed ? { heroCombo: fixed } : {}),
        ...(seed.trim() ? { seed: seed.trim() } : {}),
      });
      if (dialog.current?.open) onStart(result);
    } catch (cause) {
      setError(
        !en && cause instanceof Error
          ? cause.message
          : t(
              "开局失败，请重新核对范围",
              "Unable to start. Check your spot or reopen the active hand.",
            ),
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const summary = (i: number) => {
    const row = data?.rows[i];
    return row
      ? t(
          "有效加权 " +
            displayWeight(row.live) +
            " · 阻断 " +
            row.excluded.length,
          displayWeight(row.live) +
            " weighted · " +
            row.excluded.length +
            " blocked",
        )
      : "—";
  };
  return (
    <DialogHost
      ref={dialog}
      className={s.dialog}
      aria-labelledby="practice-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
    >
      <div className={s.sheet}>
        <header className={s.top}>
          <h2 id="practice-title">{t("指定局面练习", "Practice a spot")}</h2>
          <div role="group" aria-label={t("练习来源", "Practice source")}>
            <button
              type="button"
              disabled={busy}
              aria-pressed={mode === "ranges"}
              onClick={() => switchMode("ranges")}
            >
              {t("双方范围", "Two ranges")}
            </button>
            <button
              type="button"
              disabled={busy}
              aria-pressed={mode === "snapshot"}
              onClick={() => switchMode("snapshot")}
            >
              {t("双席快照", "Range snapshot")}
            </button>
            <button
              type="button"
              disabled={busy}
              aria-pressed={mode === "study"}
              onClick={() => switchMode("study")}
            >
              {t("已有研究", "Saved study")}
            </button>
          </div>
        </header>
        <fieldset disabled={busy} className={s.body}>
          <section className={s.seats}>
            <label>
              {t("我的位置", "My seat")}
              <select
                aria-label={t("我的位置", "My seat")}
                disabled={!!experiment}
                value={hero}
                onChange={(e) => {
                  edit({ seat: e.target.value });
                }}
              >
                <option value="0">{t("OOP · 先行动", "OOP · First")}</option>
                <option value="1">{t("IP · 后行动", "IP · Last")}</option>
                <option value="random">{t("随机位置", "Random seat")}</option>
              </select>
            </label>
            <label>
              {t("固定底牌", "Fixed hand")}
              <input
                placeholder={t("留空随机", "Random")}
                value={combo}
                onChange={(e) => {
                  edit({ combo: e.target.value });
                }}
                maxLength={8}
              />
            </label>
            <label>
              {t("复现种子", "Replay seed")}
              <input
                placeholder={t("留空随机", "Random")}
                value={seed}
                onChange={(e) => {
                  edit({ seed: e.target.value });
                }}
                maxLength={80}
              />
            </label>
            <label>
              {t("练习对手", "Opponent")}
              {mode === "study" ? (
                <ExperimentPicker
                  key={study?.rootHash ?? "unknown"}
                  en={en}
                  study={study}
                  value={choice}
                  onChange={(v) => {
                    selectExperiment(v);
                    setError("");
                  }}
                />
              ) : (
                <select
                  value={style}
                  onChange={(e) => {
                    const next = e.target.value as Style;
                    edit({ style: next, tuning: defaultTuning(next) });
                  }}
                >
                  {adjustable.map((k) => (
                    <option key={k} value={k}>
                      {opponentLabel(k, en)}
                    </option>
                  ))}
                </select>
              )}
            </label>
          </section>
          {mode === "study" ? (
            <>
              <PracticeStudyPicker
                en={en}
                value={study}
                initialId={initial?.studyId}
                initialExperiment={initial?.experiment}
                onChange={changeStudy}
                experimental={!!choice.jobId}
              />
              {experiment && <ExperimentSummary choice={choice} en={en} />}
            </>
          ) : (
            <>
              {fromHistory && mode === "ranges" && (
                <p role="note">
                  {t(
                    "离桌估算范围 · 从本街开始重新发对手底牌。后续牌和对手行动会变化，练习未沿用原手抽水或行动限制。",
                    "Estimated offline ranges. A fresh opponent hand and later cards are dealt from the street start. Original rake and subsequent actions are not applied.",
                  )}
                </p>
              )}
              {tuning && (
                <OpponentSettings
                  tuning={tuning}
                  onChange={(v) => {
                    edit({ tuning: v });
                  }}
                  en={en}
                />
              )}
              <div className={s.board}>
                <label>
                  {t("公共牌", "Board")}
                  <select
                    value={draft.randomFlop ? "random" : "fixed"}
                    onChange={(e) =>
                      update({ randomFlop: e.target.value === "random" })
                    }
                  >
                    <option value="fixed">
                      {t("指定牌面", "Fixed board")}
                    </option>
                    <option value="random">
                      {t("随机翻牌", "Random flop")}
                    </option>
                  </select>
                </label>
                {draft.randomFlop ? (
                  <small className={s.dealHint}>
                    {t(
                      "先按两席范围和阻断发底牌，再从余牌发翻牌。下一手会重新发牌。",
                      "Deal from both ranges first, then draw the flop from the remaining deck. Redraw each hand.",
                    )}
                  </small>
                ) : (
                  <>
                    <label>
                      {t("起始公共牌", "Starting board")} ·{" "}
                      <span id="practice-board-length">{t("3–5 张", "3–5 cards")}</span>
                      <input
                        aria-label={t("起始公共牌", "Starting board")}
                        aria-describedby="practice-board-length"
                        placeholder="Jh 9d 2d"
                        value={draft.board}
                        onChange={(e) => update({ board: e.target.value })}
                        maxLength={30}
                      />
                    </label>
                    <div>
                      {data && (
                        <>
                          <b>{practiceStreet(data.board.length - 2)}</b>
                          <Board cards={data.board} small />
                        </>
                      )}
                    </div>
                  </>
                )}
              </div>
              {mode === "ranges" ? (
                <>
                  <PracticeLineFields
                    en={en}
                    value={draft.preflop}
                    spot={data?.details}
                    onChange={(preflop) => update({ preflop })}
                  >
                    <label>
                      {t("起始底池 bb", "Pot bb")}
                      <input
                        inputMode="decimal"
                        value={draft.pot}
                        onChange={(e) => update({ pot: e.target.value })}
                      />
                    </label>
                    {([0, 1] as const).map((i) => (
                      <label key={i}>
                        {i === 0 ? "OOP" : "IP"} {t("后手 bb", "stack bb")}
                        <input
                          inputMode="decimal"
                          value={draft.stacks[i]}
                          onChange={(e) =>
                            update({
                              stacks: i
                                ? [draft.stacks[0], e.target.value]
                                : [e.target.value, draft.stacks[1]],
                            })
                          }
                        />
                      </label>
                    ))}
                  </PracticeLineFields>
                  <div className={s.ranges}>
                    {([0, 1] as const).map((i) => {
                      const position = i === 0 ? "OOP" : "IP",
                        entry = draft.ranges[i];
                      return (
                        <section key={i}>
                          <div>
                            <b>
                              {position}{" "}
                              {data?.details?.seats[i === 0 ? "oop" : "ip"]}{" "}
                              {t("范围", "range")}
                            </b>
                            <select
                              aria-label={
                                position + t(" 权重单位", " weight unit")
                              }
                              value={entry.unit}
                              onChange={(e) =>
                                changeRange(i, {
                                  unit:
                                    e.target.value === "percent"
                                      ? "percent"
                                      : "fraction",
                                })
                              }
                            >
                              <option value="percent">0–100%</option>
                              <option value="fraction">0–1</option>
                            </select>
                          </div>
                          <textarea
                            aria-label={position + t(" 范围", " range")}
                            spellCheck={false}
                            maxLength={65536}
                            value={entry.text}
                            onChange={(e) =>
                              changeRange(i, { text: e.target.value })
                            }
                          />
                          <small>{summary(i)}</small>
                          <RangeStudioImport
                            label={position}
                            board={data?.board ?? []}
                            onApply={(weights) =>
                              changeRange(i, draftFromWeights(weights))
                            }
                          />
                        </section>
                      );
                    })}
                  </div>
                  <small>
                    {t(
                      "合成示例可直接修改。支持 AA、AKs:37.125、AcAd:50，未写权重的组合按满权重处理。",
                      "Edit the synthetic example. Use AA, AKs:37.125 or AcAd:50. Omitted weights are full.",
                    )}
                  </small>
                </>
              ) : (
                <section className={s.pair}>
                  <label>
                    {t(
                      "Range Studio 双席快照 v1",
                      "Range Studio two-seat snapshot v1",
                    )}
                    <input
                      type="file"
                      accept=".json,application/json"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        if (file) void loadPair(file);
                      }}
                    />
                  </label>
                  {data?.details && (
                    <>
                      <strong>
                        {data.details.source.label} · {data.details.table} ·{" "}
                        {data.details.line.toUpperCase()}
                      </strong>
                      <span>
                        {t("底池", "Pot")} {data.details.potCbb / 100} bb ·{" "}
                        {t("后手", "Stack")} {data.details.stackCbb / 100} bb
                      </span>
                      <span>
                        {data.details.seats.oop} (OOP) · {summary(0)}
                      </span>
                      <span>
                        {data.details.seats.ip} (IP) · {summary(1)}
                      </span>
                    </>
                  )}
                </section>
              )}
              <details className={s.sizing}>
                <summary>
                  {t("对手下注比例", "Bot bet sizes")} ·{" "}
                  {draft.sizes.join("% / ")}%
                </summary>
                <div className={s.money}>
                  {([0, 1, 2] as const).map((i) => (
                    <label key={i}>
                      {practiceStreet(i + 1)} %
                      <input
                        inputMode="decimal"
                        value={draft.sizes[i]}
                        onChange={(e) => {
                          const sizes: PracticeDraft["sizes"] = [
                            ...draft.sizes,
                          ];
                          sizes[i] = e.target.value;
                          update({ sizes });
                        }}
                      />
                    </label>
                  ))}
                </div>
                <small>
                  {t(
                    "可选 10–200%。面对下注时，在跟注后底池上计算，受规则与有效筹码限制。",
                    "10–200% of pot after calling, bounded by legal and effective sizes.",
                  )}
                </small>
              </details>
              <details className={s.note}>
                <summary>{t("此练习不计 EV 评分 · 规则", "No EV grading · Practice rules")}</summary>
                <p>{t(
                  "对手只看公开行动、公开范围和自己的底牌。有完整翻前线的翻牌局按实际投入结算；其他局面平分起始底池，多出的一枚筹码计给 IP。",
                  "The opponent sees public actions, public ranges and its own cards. Flop spots with a full preflop line use actual contributions. Otherwise the opening pot is split; IP contributes the odd chip.",
                )}</p>
              </details>
            </>
          )}
        </fieldset>
        <footer className={s.bottom}>
          <div role="status" data-error={!!error || !!reason}>
            {busy
              ? t("正在发牌…", "Dealing…")
              : reading
                ? t("正在读取…", "Reading…")
                : error ||
                  reason ||
                  t(
                    "仅在本机保存牌局和复盘",
                    "Hands and reviews stay on this device",
                  )}
          </div>
          <button type="button" disabled={busy} onClick={onClose}>
            {t("取消", "Cancel")}
          </button>
          <button
            type="button"
            className={s.primary}
            disabled={busy || reading || !!reason || !selected}
            onClick={() => void start()}
          >
            {t("开始对局", "Deal hand")}
          </button>
        </footer>
      </div>
    </DialogHost>
  );
}
