import {
  forwardRef,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { RangeWeights } from "../study/domain";
import { setupLabel } from "../../i18n/study-setup";
import { rangeText } from "./range-text";
import {
  combineRanges,
  compactNotation,
  inspectNotation,
  type ImportUnit,
  type RangeOperation,
} from "./range-notation";
import { weightedCombos } from "./range-builder-model";
import { tr } from "./studio-scene";
import s from "./RangeExchange.module.css";

type Input = { text: string; unit?: ImportUnit; op: RangeOperation };
type Props = {
  label: string;
  action: string;
  weights: RangeWeights;
  board: string[];
  apply: (value: RangeWeights, unit: ImportUnit, op: RangeOperation) => void;
  constrain?: (value: RangeWeights) => RangeWeights;
  onEdit?: () => void;
  seat?: string;
  extra?: ReactNode;
};
export type ExchangeRef = { paste: (text: string) => void };
const number = (value: number) =>
  value > 0 && value < 0.00001
    ? value.toExponential(3)
    : Number(value.toFixed(5)).toString();
const units = () => tr(" 组", " combos");
const mass = (w: RangeWeights) => number(weightedCombos(w)) + units();
export function notationMessage(e: unknown) {
  const [key, token] = (e instanceof Error ? e.message : "").split("/");
  if (key === "range-import-size")
    return tr(
      "文本太长或组合重复，最多 100,000 字符和 1,326 个组合。",
      "Use at most 100,000 characters and 1,326 unique combos.",
    );
  if (key === "range-import-duplicate")
    return tr("组合重复 · ", "Duplicate combo · ") + token;
  return tr("检查格式和权重 · ", "Check hand and weight · ") + (token ?? "");
}
const empty: Input = { text: "", op: "replace" };

export const RangeExchange = forwardRef<ExchangeRef, Props>(
  function RangeExchange(
    {
      label,
      action,
      seat = "one",
      weights,
      board,
      constrain,
      apply,
      onEdit,
      extra,
    },
    ref,
  ) {
    const field = useRef<HTMLTextAreaElement>(null);
    const [entries, setEntries] = useState<Record<string, Input>>({});
    const draft = entries[seat] ?? empty;
    const accepted = useRef(0);
    const [notice, report] = useState("");
    const [agreed, confirm] = useState<{
      draft: Input;
      weights: RangeWeights;
    }>();
    const { text, unit, op } = draft;
    function update(patch: Partial<Input>) {
      accepted.current++;
      setEntries((prev) => ({ ...prev, [seat]: { ...draft, ...patch } }));
      onEdit?.();
      report("");
      confirm(undefined);
    }
    useImperativeHandle(ref, () => ({
      paste(value: string) {
        update({ ...empty, text: value, unit: undefined });
        requestAnimationFrame(() => field.current?.focus());
      },
    }));
    const preview = useMemo(() => {
      if (!text.trim()) return;
      try {
        return inspectNotation(text);
      } catch (e) {
        return notationMessage(e);
      }
    }, [text]);
    const parsed = typeof preview === "object" ? preview : undefined;
    const selected = unit ?? parsed?.detected;
    const fraction =
      parsed?.fraction ?? (parsed?.unweighted ? parsed.percent : undefined);
    const imported = !selected
      ? undefined
      : selected === "percent"
        ? parsed?.percent
        : fraction;
    const after = useMemo(() => {
      if (!imported) return;
      const proposed = combineRanges(weights, imported, op);
      const result = constrain ? constrain(proposed) : proposed;
      const reduced = Object.keys(proposed).some(
        (c) => proposed[c] > (result[c] ?? 0),
      );
      const live = Object.fromEntries(
        Object.entries(result).filter(
          ([c]) =>
            !board.includes(c.slice(0, 2)) && !board.includes(c.slice(2)),
        ),
      );
      return { result, reduced, live, clear: weightedCombos(result) === 0 };
    }, [weights, imported, op, constrain, board]);
    const permission = after?.clear || after?.reduced;
    const approved = agreed?.draft === draft && agreed?.weights === weights;
    const problem =
      typeof preview === "string"
        ? preview
        : parsed && unit === "fraction" && !fraction
          ? tr(
              "0–1 不能包含大于 1 的无单位权重。",
              "An unmarked weight is above 1. Select 0–100%.",
            )
          : "";
    function copy(short: boolean) {
      const u = unit ?? "percent";
      const value = short ? compactNotation(weights, u) : rangeText(weights, u);
      update({ text: value, op: "replace", unit: u });
      const tick = accepted.current;
      if (short)
        void (async () => {
          try {
            await navigator.clipboard.writeText(value);
            if (tick === accepted.current)
              report(tr("已复制到剪贴板。", "Copied."));
            return;
          } catch {
            if (tick !== accepted.current) return;
            report(
              tr(
                "剪贴板不可用，按 Ctrl+C 复制已选文本。",
                "Press Ctrl+C to copy the selected text.",
              ),
            );
          }
        })();
      requestAnimationFrame(() => {
        if (tick === accepted.current) field.current?.select();
      });
    }
    const title = tr("范围运算", "Range operation");
    return (
      <div className={s.root}>
        <div className={s.row}>
          <button
            type="button"
            aria-pressed={!unit}
            onClick={() => update({ unit: undefined })}
          >
            {tr("识别", "Auto")}
          </button>
          <button
            type="button"
            aria-pressed={unit === "percent"}
            onClick={() => update({ unit: "percent" })}
          >
            0–100%
          </button>
          <button
            type="button"
            aria-pressed={unit === "fraction"}
            onClick={() => update({ unit: "fraction" })}
          >
            0–1
          </button>
        </div>
        <textarea
          ref={field}
          aria-label={label}
          spellCheck={false}
          rows={3}
          placeholder="QQ+, A5s-A2s:35%, JhTh:12.5%"
          value={text}
          onChange={(e) => update({ text: e.target.value })}
        />
        <label className={s.operation}>
          {title}
          <select
            aria-label={title}
            value={op}
            onChange={(e) => update({ op: e.target.value as RangeOperation })}
          >
            <option value="replace">{tr("替换", "Replace")}</option>
            <option value="union">{tr("并集 · 取大", "Union · max")}</option>
            <option value="intersection">
              {tr("交集 · 取小", "Intersection · min")}
            </option>
            <option value="subtract">
              {tr("差集 · 当前减输入", "Subtract input")}
            </option>
          </select>
        </label>
        {text.trim() && (
          <div
            aria-label={tr("导入预览", "Import preview")}
            role="group"
            className={s.preview}
          >
            {problem ? (
              <span role="alert">{problem}</span>
            ) : parsed && !selected ? (
              <span>
                {tr("单位不明确，请选上方单位。", "Choose a unit above.")}
                <br />
                0–100% · {mass(parsed.percent)}
                <br />
                0–1 · {mass(fraction!)}
              </span>
            ) : (
              after &&
              imported && (
                <>
                  <span>
                    {tr("输入", "Input")}{" "}
                    {selected === "fraction" ? "0–1" : "0–100%"} ·{" "}
                    {mass(imported)}
                  </span>
                  {parsed?.small && !parsed.fraction && (
                    <span>
                      {tr(
                        "无单位的小数按百分比读取。混用单位时，请给百分数加 % 再选 0–1。",
                        "Unmarked decimals are percentages. To mix scales, mark percentages with % and choose 0–1.",
                      )}
                    </span>
                  )}
                  <b>
                    {mass(weights)} → {mass(after.result)}
                  </b>
                  {board.length > 0 && (
                    <span>
                      {tr("排除公牌后 ", "After board removal ")}
                      {mass(after.live)}
                    </span>
                  )}
                  {seat !== "one" && (
                    <span>
                      {tr(
                        "含零权重，整席覆写。",
                        "Replaces the whole seat including zeros.",
                      )}
                    </span>
                  )}
                  {permission && (
                    <label className={s.confirm}>
                      <input
                        type="checkbox"
                        checked={approved}
                        onChange={(e) =>
                          confirm(
                            e.target.checked ? { draft, weights } : undefined,
                          )
                        }
                      />
                      {after.clear
                        ? tr(
                            "结果为空，确认清空",
                            "Empty result. Clear this range",
                          )
                        : tr(
                            "输入超出上游，确认按上限应用",
                            "Limit to available upstream weight",
                          )}
                    </label>
                  )}
                </>
              )
            )}
          </div>
        )}
        <div className={s.row}>
          <button
            type="button"
            className={s.apply}
            disabled={!after || !selected || (permission && !approved)}
            onClick={() => {
              if (!after || !selected) return;
              update({ unit: undefined, op: "replace" });
              apply(after.result, selected, op);
            }}
          >
            {action}
          </button>
          <button
            type="button"
            onClick={() => copy(true)}
            disabled={!weightedCombos(weights)}
          >
            {tr("复制简写", "Copy compact")}
          </button>
          <button type="button" onClick={() => copy(false)}>
            {setupLabel("复制范围到文本框")}
          </button>
          {extra}
        </div>
        {notice && <small>{notice}</small>}
        <small>
          {tr(
            "TT+ 含更大对子，AJo+ 固定首张。76s-T9s 为连张。% 始终按百分比。",
            "TT+ includes higher pairs. AJo+ keeps A fixed. Use 76s-T9s for connectors. % always means percent.",
          )}
        </small>
      </div>
    );
  },
);
