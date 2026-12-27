import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Board, ComboCards } from "../../shared/ui";
import { practiceStreet } from "../../i18n/practice-messages";
import { gameCall } from "./client";
import {
  seatNames,
  type HistoryItem,
  type HistoryStep,
  type HistoryRow,
  type HistorySeed,
} from "./history-record";
import {
  manualHand,
  parseFinishedHand,
  type ManualInput,
} from "./history-text";
import { keyDecision, studyFromHistory } from "./history-study";
import { actionText, money, seatLabel, value } from "./PracticeDecision";
import { teachingAvailable } from "./PracticeReview";
import s from "./HistoryReview.module.css";

type Index = { offset: number; total: number; entries: HistoryRow[] };
const blank: ManualInput = {
  hero: 0,
  heroCards: "",
  opponentCards: "",
  board: "",
  stacks: ["", ""],
  streets: ["", "", "", ""],
  winner: "",
  pot: "",
  rake: "0",
};
const example: ManualInput = {
  hero: 0,
  heroCards: "7d 7h",
  opponentCards: "",
  board: "Jh 9d 2d 3c 4s",
  stacks: ["100", "100"],
  streets: ["3 C", "X 3 C", "X X", "X 12 F"],
  winner: "1",
  pot: "12",
  rake: "0.5",
};
const originName = (format: HistoryRow["format"], en: boolean) =>
  format === "gg"
    ? "GGPoker"
    : format === "stars"
      ? "PokerStars"
      : en
        ? "Manual"
        : "手工";
function manualFields(
  en: boolean,
  v: ManualInput,
  update: (v: ManualInput) => void,
) {
  const t = (a: string, b: string) => (en ? b : a);
  const key = (
    k: "heroCards" | "opponentCards" | "board" | "pot" | "rake",
    placeholder: string,
  ) => (
    <input
      autoComplete="off"
      maxLength={60}
      value={v[k]}
      placeholder={placeholder}
      onChange={(e) => update({ ...v, [k]: e.target.value })}
    />
  );
  return (
    <>
      <div className={s.row}>
        <strong>
          {t(
            "已结束单挑 · 盲注 0.5 / 1 bb",
            "Completed heads-up · blinds 0.5 / 1 bb",
          )}
        </strong>
        <button type="button" onClick={() => update(example)}>
          {t("填入合成示例", "Fill synthetic example")}
        </button>
      </div>
      <div className={s.fields}>
        <label>
          {t("本人位置", "Hero position")}
          <select
            value={v.hero}
            onChange={(e) => update({ ...v, hero: Number(e.target.value) })}
          >
            <option value={0}>BB · OOP</option>
            <option value={1}>BTN/SB · IP</option>
          </select>
        </label>
        {v.stacks.map((x, i) => (
          <label key={i}>
            {seatNames(2)[i]} {t("起始筹码", "start")} (bb)
            <input
              inputMode="decimal"
              autoComplete="off"
              maxLength={14}
              value={x}
              placeholder="100"
              onChange={(e) =>
                update({
                  ...v,
                  stacks: v.stacks.map((a, j) =>
                    i === j ? e.target.value : a,
                  ),
                })
              }
            />
          </label>
        ))}
        <label>
          {t("本人底牌", "Hero cards")}
          {key("heroCards", "7d 7h")}
        </label>
        <label>
          {t("对手亮牌 · 可空", "Opponent, if shown")}
          {key("opponentCards", t("未知请留空", "Leave unknown blank"))}
        </label>
        <label>
          {t("实际公共牌", "Dealt board")}
          {key("board", "Jh 9d 2d 3c 4s")}
        </label>
      </div>
      <p className={s.note}>
        {t(
          "每街按顺序用空格分隔。X 过牌，C 跟注，F 弃牌，数字为下注或加注到的本街总额（bb）。翻前按钮先行动，翻后大盲先行动。未发牌的街留空。",
          "Use spaces. X checks, C calls, F folds. A number sets the total street bet in bb. BTN acts first preflop, BB first postflop. Leave unused streets blank.",
        )}
      </p>
      <div className={s.streets}>
        {v.streets.map((x, i) => (
          <label key={i}>
            {i ? practiceStreet(i) : t("翻前", "Preflop")}
            <input
              maxLength={280}
              autoComplete="off"
              value={x}
              placeholder={example.streets[i]}
              onChange={(e) =>
                update({
                  ...v,
                  streets: v.streets.map((a, j) =>
                    i === j ? e.target.value : a,
                  ),
                })
              }
            />
          </label>
        ))}
      </div>
      <div className={s.fields}>
        <label>
          {t("底池 · 退回后抽水前", "Pot after returns, before rake")} (bb)
          {key("pot", "12")}
        </label>
        <label>
          {t("实际抽水", "Rake")} (bb){key("rake", "0.5")}
        </label>
        <label>
          {t("获奖者", "Winner")}
          <select
            value={v.winner}
            onChange={(e) => update({ ...v, winner: e.target.value })}
          >
            <option value="">{t("请选择", "Choose")}</option>
            <option value="0">BB</option>
            <option value="1">BTN/SB</option>
            <option value="split">{t("平分", "Split")}</option>
          </select>
        </label>
      </div>
    </>
  );
}
function label(step: HistoryStep, en: boolean) {
  return step.kind === "raise"
    ? actionText((step.callCbb ? "raise-to:" : "bet-to:") + step.toCbb, en)
    : actionText(step.kind, en) +
        (step.kind === "call" ? " " + money(step.paidCbb) : "");
}
function Review({
  item: v,
  en,
  busy,
  run,
  onPractice,
}: {
  item: HistoryItem;
  en: boolean;
  busy: boolean;
  run: (f: () => Promise<void>) => void;
  onPractice: (seed: HistorySeed, combo: string) => void;
}) {
  const t = (a: string, b: string) => (en ? b : a);
  const navigate = useNavigate();
  const { record: h, review: r } = v;
  const [i, select] = useState(
    r.key[0] ?? [...r.steps].reverse().find(keyDecision)?.index ?? 0,
  );
  const step = r.steps[Math.max(i, 0)],
    seats = seatNames(h.cards.length),
    eligible = keyDecision(step);
  const [seed, setSeed] = useState<HistorySeed>();
  const draft =
    seed && seed.decision === step.index ? studyFromHistory(seed) : undefined;
  const limit = Math.min(
    ...step.initial.seats.map((k) => step.initial.stacksCbb[k]),
  );
  const chosen = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    chosen.current?.scrollIntoView({ block: "nearest" });
  }, [i]);
  const loadSeed = async () => {
    const data = await gameCall<HistorySeed>("game_history_draft", {
      id: v.id,
      decision: step.index,
    });
    if (
      data.id !== v.id ||
      data.digest !== v.digest ||
      data.decision !== step.index
    )
      throw Error(t("来源已变", "Source changed"));
    studyFromHistory(data);
    setSeed(data);
  };
  const ask = async () => {
    const target = { handId: v.id, decision: step.index };
    if (!(await teachingAvailable()))
      throw Error(
        t(
          "当前主机没有开放练习教练",
          "Practice coaching is unavailable on this host.",
        ),
      );
    await gameCall("game_history_teaching", { id: v.id, decision: step.index });
    navigate("/solver/real", { state: { coachTeaching: target } });
  };
  return (
    <>
      <div className={s.row}>
        <strong>
          {originName(h.format, en)} · {h.cards.length} {t("人", "players")} ·{" "}
          {t("本人", "Hero")} {seats[h.hero]}
        </strong>
        <span>
          {t("原始大盲", "Original big blind")} {h.bigBlind}　·　
          {t("净额", "Net")} {money(r.netCbb[h.hero])}
        </span>
      </div>
      <details>
        <summary>
          {t("查看结算和已知亮牌", "Settlement and shown hands")}
        </summary>
        <p>
          {t("底池", "Pot")} {money(h.potCbb)} · {t("抽水", "Rake")}{" "}
          {money(h.rakeCbb)}
          {r.refund &&
            " · " +
              t("退回", "Return") +
              " " +
              seats[r.refund.seat] +
              " " +
              money(r.refund.cbb)}
        </p>
        <p>
          {r.showdown === "verified"
            ? t("已按亮牌核对胜负。", "Winner verified against shown cards.")
            : r.showdown === "fold"
              ? t("弃牌结束。", "Ended by a fold.")
              : t(
                  "亮牌不完整，胜负仅按派奖记录。",
                  "Incomplete showdown. Payouts as reported.",
                )}
        </p>
        <p>
          {h.cards
            .map(
              (c, k) =>
                seats[k] +
                " " +
                (c ?? t("未知", "unknown")) +
                " · " +
                money(r.netCbb[k]),
            )
            .join("　")}
        </p>
      </details>
      <div className={s.layout}>
        <div
          className={s.steps}
          role="group"
          aria-label={t("行动顺序", "Actions")}
        >
          {r.steps.map((x, j) => (
            <button
              key={j}
              ref={step.index === j ? chosen : null}
              aria-pressed={step.index === j}
              onClick={() => {
                select(j);
                setSeed(undefined);
              }}
            >
              <span>
                {j + 1}　
                {x.street ? practiceStreet(x.street) : t("翻前", "Preflop")} ·{" "}
                {seats[x.seat]}
                {r.key.includes(j) ? " ★" : ""}
              </span>
              <b>{label(x, en)}</b>
            </button>
          ))}
        </div>
        <div className={s.detail}>
          <div className={s.cards}>
            <ComboCards combo={h.cards[h.hero]!} />
            {step.board.length > 0 && <Board cards={step.board} small />}
          </div>
          <h3>
            {step.index + 1} · {seats[step.seat]}
            {step.seat === h.hero ? t("（你）", " (you)") : ""}　
            {label(step, en)}
          </h3>
          <div className={s.prices}>
            <span>
              {t("行动前底池", "Pot before action")}
              <b>{money(step.potCbb)}</b>
            </span>
            <span>
              {t("行动方后手", "Stack behind")}
              <b>{money(step.stacksCbb[step.seat])}</b>
            </span>
            <span>
              {t("有效待跟", "Effective call")}
              <b>{money(step.callCbb)}</b>
            </span>
            <span>
              {t("实际追加", "Added")}
              <b>{money(step.paidCbb)}</b>
            </span>
          </div>
          {step.live.length === 2 && step.callCbb > 0 && (
            <p>
              {t("可争夺底池", "Contestable")} {money(step.contestablePotCbb)} ·{" "}
              {t("静态跟注门槛", "Immediate pot odds")}{" "}
              {value(
                (100 * step.callCbb) / (step.contestablePotCbb + step.callCbb),
              )}
              %
            </p>
          )}
          <p className={s.note}>
            {t(
              "★ 按本人相对底池的待跟或新增投入取前三步。门槛未计后续下注与抽水，不能据此判错。",
              "★ Top three hero decisions by relative price or investment. Immediate odds exclude future betting and rake. No error grading.",
            )}
          </p>
          {eligible ? (
            <>
              <div className={s.actions}>
                <button
                  className={s.primary}
                  disabled={busy}
                  onClick={() => run(loadSeed)}
                >
                  {t("生成研究草稿", "Prepare study draft")}
                </button>
                <button disabled={busy} onClick={() => run(ask)}>
                  {t("教练预览", "Coach preview")}
                </button>
              </div>
              <p className={s.note}>
                {t(
                  "教练只读本人当时底牌和公开行动。预览不发送。",
                  "The coach sees your cards and prior public action. Previewing sends nothing to a model.",
                )}
              </p>
            </>
          ) : (
            <p>
              {t(
                "研究和教学需选择本人在街初即为双人的翻后决定。",
                "Select a hero decision on a postflop street starting heads-up.",
              )}
            </p>
          )}
        </div>
      </div>
      {seed && draft && (
        <div
          className={s.draft}
          role="region"
          aria-label={t("离桌研究草稿", "Offline study draft")}
        >
          <h3>
            {t("本街初始条件 · 估算范围", "Street start · estimated ranges")}
          </h3>
          <p>
            {seed.board.join(" ")} · {t("底池", "Pot")} {money(seed.potCbb)} ·{" "}
            {t("有效后手", "Effective stack")} {money(limit)} ·{" "}
            {t("本人", "Hero")} {seatLabel(seed.hero)}
          </p>
          <p>
            {seed.seats
              .map(
                (pos, k) =>
                  seatLabel(k) +
                  " " +
                  seats[pos] +
                  " " +
                  money(seed.stacksCbb[k]) +
                  " · " +
                  Object.keys(seed.ranges[k]).length +
                  t(" 组合", " combos"),
              )
              .join("　")}
          </p>
          <p>
            {t("从本街开始", "This street")}　
            {r.steps
              .slice(step.initial.first, step.index + 1)
              .map((x) => seats[x.seat] + " " + label(x, en))
              .join(" → ")}
          </p>
          <p className={s.note}>
            {t(
              "范围假设采用 Range Studio 示例排序和此前翻前价格，对方亮牌、后续行动与牌面不参与。",
              "Range assumptions use Range Studio’s sample ordering and preflop prices. They ignore shown opponent cards, later actions and later cards.",
            )}
            {seed.assumption === "multiway-prefix"
              ? t(
                  "此前有多人翻后行动，仅使用翻前估算。",
                  "A prior street was multiway. Only preflop action is modeled.",
                )
              : seed.assumption === "public-prefix"
                ? t(
                    "已用此前双人街的公开行动调整相对权重。",
                    "Adjusted for earlier heads-up streets.",
                  )
                : null}
          </p>
          <p>
            {t(
              "草稿使用无抽水、有效后手模型。",
              "Draft uses effective stacks without rake.",
            )}
            {draft.capped &&
              t(
                "原手超出可跟的部分单列，研究只使用有效全下。",
                "The excess is excluded from the modeled all-in.",
              )}
            {draft.suggested &&
              t(
                "此前没有主动下注，草稿建议双方以半池起步，受最小下注和后手限制。",
                "No bet observed. Start with half pot for both seats, bounded by minimum and stack.",
              )}
            {seed.line.filter((x) => x.kind === "raise").length > 2 &&
              t(
                "本街各席共用各自的加注菜单，可能产生原手以外的分支。",
                "A seat shares its raise sizes across this street, so additional branches may appear.",
              )}
            {seed.board.length < 5 &&
              t("后街暂设过牌到底。", "Later streets initially check through.")}
          </p>
          {!draft.studioDraft && (
            <p role="alert">
              {t(
                "所选行动无法按当前金额和加注上限精确还原，未转入研究。可保留原手并另设练习。",
                "This line exceeds the raise cap or cannot be encoded at the exact price. Study transfer is unavailable.",
              )}
            </p>
          )}
          <div className={s.actions}>
            <button
              className={s.primary}
              disabled={busy || !draft.studioDraft}
              onClick={() =>
                navigate("/solver/real?new=1", {
                  state: { studioDraft: draft.studioDraft },
                })
              }
            >
              {t("转入研究 · 待预检", "Open study for preflight")}
            </button>
            <button
              disabled={busy || seed.stacksCbb.some((x) => x > 20000)}
              onClick={() => onPractice(seed, h.cards[h.hero]!)}
            >
              {t("用估算范围练习", "Practice estimated ranges")}
            </button>
          </div>
          {seed.stacksCbb.some((x) => x > 20000) && (
            <p>
              {t(
                "单席后手超过 200 bb，不能转入练习。",
                "Practice requires each stack to be at most 200 bb.",
              )}
            </p>
          )}
        </div>
      )}
    </>
  );
}
type Props = {
  en: boolean;
  onClose: () => void;
  onPractice: (seed: HistorySeed, combo: string) => void;
};
export function HistoryReview({ en, onClose, onPractice }: Props) {
  const t = (a: string, b: string) => (en ? b : a);
  const dialog = useRef<HTMLDialogElement>(null),
    lock = useRef(false);
  const [tab, setTab] = useState<"text" | "manual" | "list">("text");
  const [text, setText] = useState(""),
    [manual, setManual] = useState<ManualInput>(blank),
    [confirmed, confirm] = useState(false);
  const [busy, setBusy] = useState(false),
    [error, fail] = useState("");
  const [item, open] = useState<HistoryItem>(),
    [list, setList] = useState<Index>();
  useEffect(() => {
    const d = dialog.current!;
    d.showModal();
    return () => d.close();
  }, []);
  const run = async (fn: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    fail("");
    try {
      await fn();
    } catch (e) {
      fail(
        e instanceof Error
          ? e.message.slice(0, 420)
          : t("读取失败", "Unable to read hand"),
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  function page(offset: number) {
    void run(async () =>
      setList(await gameCall<Index>("game_history_list", { offset })),
    );
  }
  function change(next: typeof tab) {
    open(undefined);
    setTab(next);
    fail("");
    confirm(false);
    if (next === "list") page(0);
  }
  function save() {
    void run(async () => {
      if (!confirmed) return;
      const record =
        tab === "text" ? parseFinishedHand(text) : manualHand(manual);
      const v = await gameCall<HistoryItem>("game_history_save", {
        record,
        confirmation: "finished-off-table/1",
      });
      open(v);
      setText("");
      setManual(blank);
      confirm(false);
    });
  }
  return (
    <dialog
      className={s.dialog}
      aria-label={t("离桌牌谱", "Offline hand history")}
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
    >
      <header className={s.row}>
        <h2>{t("离桌牌谱", "Offline hand history")}</h2>
        {(["text", "manual", "list"] as const).map((m) => (
          <button
            key={m}
            disabled={busy}
            aria-pressed={!item && tab === m}
            onClick={() => change(m)}
          >
            {m === "text"
              ? t("导入文本", "Import text")
              : m === "manual"
                ? t("手工录入", "Manual entry")
                : t("本机牌谱", "Saved hands")}
          </button>
        ))}
        <button disabled={busy} onClick={onClose}>
          {t("关闭", "Close")}
        </button>
      </header>
      {error && (
        <p role="alert" className={s.error}>
          {error}
        </p>
      )}
      <div className={s.body} key={item?.id ?? tab}>
        {item ? (
          <Review {...{ en, busy, run, item, onPractice }} />
        ) : tab === "list" ? (
          <>
            {list && (
              <>
                <div className={s.row}>
                  <span>
                    {t("本机已完局记录", "Completed local hands")} ·{" "}
                    {list.total}
                  </span>
                  <div className={s.actions}>
                    <button
                      disabled={busy || !list.offset}
                      onClick={() => page(list.offset - 20)}
                    >
                      {t("上一页", "Previous")}
                    </button>
                    <button
                      disabled={busy || list.offset + 20 >= list.total}
                      onClick={() => page(list.offset + 20)}
                    >
                      {t("下一页", "Next")}
                    </button>
                  </div>
                </div>
                <div className={s.list}>
                  {list.entries.map((v, j) => (
                    <button
                      key={v.id}
                      disabled={busy}
                      onClick={() =>
                        run(async () =>
                          open(
                            await gameCall<HistoryItem>("game_history_get", {
                              id: v.id,
                            }),
                          ),
                        )
                      }
                    >
                      <span>
                        #{list.total - list.offset - j} ·{" "}
                        {originName(v.format, en)} · {v.players}{" "}
                        {t("人", "players")} · {seatNames(v.players)[v.hero]}
                      </span>
                      <span>{v.board.join(" ") || t("翻前", "Preflop")}</span>
                      <b>{money(v.netCbb)}</b>
                    </button>
                  ))}
                </div>
              </>
            )}
          </>
        ) : (
          <>
            {tab === "text" ? (
              <>
                <h3>{t("导入已结束的一手", "Import one completed hand")}</h3>
                <p>
                  {t(
                    "支持 PokerStars、GGPoker 英文无限注现金桌，2–9 人。须含本人底牌、派奖和 SUMMARY。暂不支持前注、边池、多次发牌或特殊抽取。",
                    "English PokerStars or GGPoker no-limit cash, 2–9 players. Include your hole cards, payout and SUMMARY. No antes, side pots, multiple boards or extra fees.",
                  )}
                </p>
                <label className={s.file}>
                  {t("读取本地文本文件", "Read local text file")}
                  <input
                    type="file"
                    accept=".txt,text/plain"
                    disabled={busy}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (!file) return;
                      void run(async () => {
                        if (file.size > 131072)
                          throw Error(
                            t("每手最多 128 KiB", "128 KiB per hand"),
                          );
                        setText(await file.text());
                        confirm(false);
                      });
                    }}
                  />
                </label>
                <textarea
                  aria-label={t("已结束的牌谱文本", "Completed hand text")}
                  placeholder={t(
                    "粘贴一手完整牌谱，含 *** SUMMARY ***",
                    "Paste one hand with *** SUMMARY ***",
                  )}
                  spellCheck={false}
                  autoComplete="off"
                  value={text}
                  disabled={busy}
                  onChange={(e) => {
                    setText(e.target.value);
                    confirm(false);
                  }}
                />
              </>
            ) : (
              manualFields(en, manual, (v) => {
                setManual(v);
                confirm(false);
              })
            )}
            <p className={s.note}>
              {t(
                "只保存在此工作区。去掉昵称、原文和站点牌谱号后保留座位、底牌、动作与结算。同一记录重复导入只保留一份，不影响训练成绩。",
                "Local workspace only. Store seats, known cards, actions and settlement without player names, raw text or site IDs. Reimports are deduplicated. No effect on training scores.",
              )}
            </p>
            <div className={s.row}>
              <label>
                <input
                  type="checkbox"
                  checked={confirmed}
                  disabled={busy}
                  onChange={(e) => confirm(e.target.checked)}
                />{" "}
                {t(
                  "确认这手已经结束，仅用于离桌复盘",
                  "The hand is finished and for off-table review only",
                )}
              </label>
              <button
                className={s.primary}
                onClick={save}
                disabled={
                  !confirmed || busy || (tab === "text" && !text.trim())
                }
              >
                {t("核对并保存", "Verify and save")}
              </button>
            </div>
          </>
        )}
        {busy && <p role="status">{t("正在核对…", "Checking…")}</p>}
      </div>
    </dialog>
  );
}
