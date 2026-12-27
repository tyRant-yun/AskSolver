import { practiceStreet } from "../../i18n/practice-messages";
import {
  practiceTuning,
  type PracticeTuning,
  type PracticeOpponent,
  type PracticeMethod,
} from "./practice";
import s from "./PracticeSpot.module.css";

export const adjustable = [
  "balanced",
  "tight",
  "loose",
  "aggressive",
  "pool",
  "custom",
  "teacher",
] as const;
export type Style = (typeof adjustable)[number];
export function opponentLabel(opponent: PracticeOpponent, en: boolean) {
  return {
    balanced: en ? "Balanced estimate" : "均衡近似",
    tight: en ? "Tight-passive" : "紧弱型",
    loose: en ? "Calling station" : "松弱型",
    aggressive: en ? "Aggressive" : "激进型",
    pool: en ? "Underbluff drill" : "转河少诈唬",
    custom: en ? "Custom frequencies" : "自定义频率",
    teacher: en ? "Targeted drill" : "教学对手",
    policy: en ? "Study policy" : "同档策略",
  }[opponent];
}

export function methodLabel(method: PracticeMethod, en: boolean) {
  return {
    fixed: en ? "Fixed frequencies" : "固定频率",
    sweep: en ? "River range search" : "河牌范围搜索",
    local: en
      ? "Outside limited tree · estimate at actual price"
      : "有限树外 · 按实际价格重估",
    river: en ? "Limited river tree" : "河牌有限树近似",
    showdown: en ? "Range vs call price" : "估计范围与跟注价格",
    equity: en ? "Range equity estimate" : "范围权益估计",
    style: en ? "Style estimate" : "风格推演",
    drill: en ? "Targeted practice" : "针对练习",
    archive: en ? "Study policy" : "同档策略",
    experiment: en ? "Experiment frequencies" : "按实验频率行动",
  }[method];
}

export function defaultTuning(style: Style): PracticeTuning | undefined {
  switch (style) {
    case "balanced":
      return { kind: "balanced", search: true, raises: true };
    case "custom":
      return { kind: "custom", betPct: 45, foldPct: 35, raisePct: 15 };
    case "pool":
      return { kind: "pool", reductionPct: 60 };
    case "teacher":
      return { kind: "teacher", street: 3, target: "pressure" };
  }
}

export function tuningError(
  tuning: PracticeTuning | undefined,
  street: number,
  en: boolean,
) {
  if (!tuning) return "";
  if (!practiceTuning.safeParse(tuning).success && tuning.kind === "balanced")
    return en
      ? "Use 10–200% with up to two decimal places and 0–3 regular raise levels."
      : "请填写 10–200%（最多两位小数），常规加注层数为 0–3";
  if (!practiceTuning.safeParse(tuning).success)
    return en
      ? "Use 0–100%. Fold and raise must total at most 100%."
      : "请填入 0–100% 的频率，弃牌与加注之和不可超过 100%";
  if (tuning.kind === "teacher" && tuning.street < street)
    return en
      ? "Choose a target street at or after the start."
      : "教学目标街道不能早于起始街";
  return "";
}

function MenuControls({
  value,
  onChange,
  en,
}: {
  value: NonNullable<Extract<PracticeTuning, { kind: "balanced" }>["menu"]>;
  onChange: (menu: typeof value) => void;
  en: boolean;
}) {
  return (
    <>
      {(["extraBetBps", "raiseBps"] as const).map((k) => {
        const isBet = k === "extraBetBps";
        return (
          <label key={k}>
            {isBet
              ? en
                ? "Second bet %"
                : "第二下注 %"
              : en
                ? "Raise after call %"
                : "跟完再加 %"}
            <input
              type="number"
              min="10"
              max="200"
              step="0.01"
              value={Number.isFinite(value[k]) ? value[k] / 100 : ""}
              disabled={!isBet && value.regularRaises === 0}
              onChange={(e) =>
                onChange({
                  ...value,
                  [k]: Number((e.target.valueAsNumber * 100).toFixed(6)),
                })
              }
            />
          </label>
        );
      })}
      <label>
        {en ? "Raise levels" : "常规加注层数"}
        <select
          value={value.regularRaises}
          onChange={(e) =>
            onChange({
              ...value,
              regularRaises: Number(e.target.value),
              ...(e.target.value === "0" &&
              (!Number.isInteger(value.raiseBps) ||
                value.raiseBps < 1000 ||
                value.raiseBps > 20000)
                ? { raiseBps: 7500 }
                : {}),
            })
          }
        >
          <option value="0">{en ? "All-in only" : "只可全下"}</option>
          {[1, 2, 3].map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}

function Percent({
  title,
  value,
  onChange,
}: {
  title: string;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <label>
      {title} %
      <input
        type="number"
        min="0"
        max="100"
        step="any"
        value={Number.isFinite(value) ? value : ""}
        onChange={(e) => onChange(e.target.valueAsNumber)}
      />
    </label>
  );
}
export function OpponentSettings({
  tuning,
  onChange,
  en,
}: {
  tuning: PracticeTuning;
  onChange: (next: PracticeTuning) => void;
  en: boolean;
}) {
  const t = (zh: string, english: string) => (en ? english : zh);
  if (tuning.kind === "balanced")
    return (
      <section className={tuning.menu ? s.line : s.pool}>
        <div className={tuning.menu ? s.seats : undefined}>
          <label>
            {t("河牌算法", "River strategy")}
            <select
              value={
                tuning.menu
                  ? "menu"
                  : tuning.raises
                    ? "raises"
                    : tuning.search
                      ? "search"
                      : "v2"
              }
              onChange={(e) =>
                onChange({
                  kind: "balanced",
                  search: e.target.value !== "v2",
                  ...(e.target.value === "menu"
                    ? {
                        menu: {
                          extraBetBps: 3300,
                          raiseBps: 7500,
                          regularRaises: 1,
                        },
                      }
                    : {}),
                  ...(e.target.value === "raises"
                    ? { raises: true as const }
                    : {}),
                })
              }
            >
              <option value="menu">
                {t("多尺度搜索 · v5", "Multiple sizes · v5")}
              </option>
              <option value="raises">
                {t("含加注搜索 · v4", "Bet and raise search · v4")}
              </option>
              <option value="search">
                {t("范围搜索 · v3", "Range search · v3")}
              </option>
              <option value="v2">{t("原估计 · v2", "Baseline · v2")}</option>
            </select>
          </label>
          {tuning.menu && (
            <MenuControls
              value={tuning.menu}
              en={en}
              onChange={(menu) => onChange({ ...tuning, menu })}
            />
          )}
        </div>
        <small>
          {tuning.menu
            ? t(
                "河牌可用主尺度（见下方对手下注比例）、第二下注和有效全下。每层可按跟完后的底池加注，超过层数只保留全下。支持不等后手，手输其他合法金额会按实价重算。此前街或超出搜索限制时用 v2。",
                "The river offers the main size below, a second bet and the effective all-in. Raises use the pot after calling. Only all-in remains beyond the chosen levels. Unequal stacks and custom legal amounts are supported. Earlier streets and unsupported lines use v2.",
              )
            : tuning.raises
              ? t(
                  "按河牌比例搜索到有效全下。双方后手相同时，支持每步一个金额、最多四次加注。其他街、改价或超出支持范围时沿用 v2。",
                  "Uses one river size per step through the effective all-in. With equal stacks, searches up to four raises. Uses v2 on earlier streets, at other prices or beyond these limits.",
                )
              : tuning.search
                ? t(
                    "仅搜索单一有效全下尺度。其他街、不同金额或仍可加注时沿用 v2。完局可逐步查看。",
                    "Searches one effective all-in size. Uses v2 on earlier streets, at other prices or when a raise is possible. Review the method after play.",
                  )
                : t(
                    "河牌小范围使用有限树，较宽范围按权益和实际价格估计。",
                    "Uses a limited river tree for small ranges and equity at the actual price for wider ones.",
                  )}
        </small>
      </section>
    );
  if (tuning.kind === "custom") {
    const { betPct, foldPct, raisePct } = tuning;
    const update = (values: Partial<typeof tuning>) =>
      onChange({ ...tuning, ...values });
    return (
      <section className={s.line}>
        <div className={s.seats}>
          <Percent
            title={t("主动下注", "Open bet")}
            value={betPct}
            onChange={(betPct) => update({ betPct })}
          />
          <Percent
            title={t("面对下注弃牌", "Fold vs bet")}
            value={foldPct}
            onChange={(foldPct) => update({ foldPct })}
          />
          <Percent
            title={t("面对下注加注", "Raise vs bet")}
            value={raisePct}
            onChange={(raisePct) => update({ raisePct })}
          />
          <label>
            {t("面对下注跟注", "Call vs bet")} %
            <output>
              {tuningError(tuning, 1, en)
                ? "—"
                : +(100 - foldPct - raisePct).toFixed(6)}
            </output>
          </label>
        </div>
        <small>
          {t(
            "各街按固定频率抽样，不看牌力。不能再加注时，这部分频率改为跟注。",
            "Samples fixed frequencies on every street, regardless of hand strength. Unavailable raises become calls.",
          )}
        </small>
      </section>
    );
  }
  if (tuning.kind === "pool")
    return (
      <section className={s.pool}>
        <Percent
          title={t("弱牌下注减少", "Weak bets cut")}
          value={tuning.reductionPct}
          onChange={(reductionPct) => onChange({ ...tuning, reductionPct })}
        />
        <small>
          {t(
            "转河估计权益低于 35% 时，按此比例把下注或加注转为过牌或跟注。仅为练习假设。",
            "On turns and rivers with estimated equity below 35%, shift this share of aggression to checks or calls. A training hypothesis.",
          )}
        </small>
      </section>
    );
  return (
    <section className={s.money}>
      <label>
        {t("教学目标街", "Focus street")}
        <select
          value={tuning.street}
          onChange={(e) =>
            onChange({ ...tuning, street: Number(e.target.value) })
          }
        >
          {[1, 2, 3].map((i) => (
            <option value={i} key={i}>
              {practiceStreet(i)}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t("针对练习", "Drill")}
        <select
          value={tuning.target}
          onChange={(e) =>
            onChange({
              ...tuning,
              target: e.target.value === "raise" ? "raise" : "pressure",
            })
          }
        >
          <option value="pressure">{t("面对下注", "Facing a bet")}</option>
          <option value="raise">{t("应对加注", "Facing a raise")}</option>
        </select>
      </label>
      <small>
        {t(
          "前几街倾向过牌或跟注，目标街增加相应行动机会。按真实牌堆发牌，不保证触发。",
          "Favors passive play before the target street, then increases the selected action when legal. Deals stay random.",
        )}
      </small>
    </section>
  );
}

export function tuningSummary(tuning: PracticeTuning, en: boolean) {
  if (tuning.kind === "balanced")
    return tuning.menu
      ? (en ? "Multiple sizes · v5 · Extra " : "多尺度搜索 · v5 · 第二下注 ") +
          tuning.menu.extraBetBps / 100 +
          "% · " +
          (tuning.menu.regularRaises
            ? (en ? "Raise " : "加注 ") +
              tuning.menu.raiseBps / 100 +
              "% × " +
              tuning.menu.regularRaises
            : en
              ? "All-in raises only"
              : "仅全下加注")
      : tuning.raises
        ? en
          ? "River bet and raise search · v4"
          : "河牌含加注搜索 · v4"
        : tuning.search
          ? en
            ? "River search enabled · v3"
            : "已启用河牌搜索 · v3"
          : en
            ? "Baseline · v2"
            : "原估计 · v2";
  if (tuning.kind === "teacher")
    return (
      practiceStreet(tuning.street) +
      " · " +
      (tuning.target === "raise"
        ? en
          ? "Raise"
          : "加注"
        : en
          ? "Bet"
          : "主动下注")
    );
  if (tuning.kind === "pool")
    return (
      (en ? "Weak bets cut by " : "弱牌下注减少 ") + tuning.reductionPct + "%"
    );
  return (
    (en ? "Open bet / Fold / Raise " : "主动下注 / 弃牌 / 加注 ") +
    [tuning.betPct, tuning.foldPct, tuning.raisePct].join("% / ") +
    "%"
  );
}
