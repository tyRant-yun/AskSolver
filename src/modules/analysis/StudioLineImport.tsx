import { useEffect, useRef, useState } from "react";
import { weightedCombos } from "./range-builder-model";
import {
  lineKeys,
  slots,
  positionNames,
  type StudioData,
} from "./studio-session";
import s from "./RangeStudio.module.css";

export function StudioLineImport({
  lines,
  initial,
  onApply,
  onClose,
}: {
  lines: StudioData[];
  initial: StudioData;
  onApply: (line: StudioData) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [line, choose] = useState(initial);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const { sizes, pair, ranges } = line;
  const seats = positionNames(pair);
  const label = (data: StudioData) =>
    (data.pair?.join(" 对 ") ?? "HU") + " · " + data.sizes.stack + " bb";
  return (
    <dialog
      ref={dialog}
      aria-labelledby="studio-import-title"
      className={s.importDialog}
      onCancel={onClose}
    >
      <h2 id="studio-import-title">
        {lines.length > 1 ? "导入研究范围包" : "导入行动线"}
      </h2>
      {lines.length > 1 && (
        <select
          aria-label="选择研究行动线"
          value={lines.indexOf(line)}
          onChange={(e) => choose(lines[Number(e.target.value)])}
        >
          {lines.map((entry, i) => (
            <option key={i} value={i}>
              {label(entry)} · {entry.sizes.open || "—"} /{" "}
              {entry.sizes.three || "—"} / {entry.sizes.four || "—"}
              {entry.reference && " · " + entry.reference}
            </option>
          ))}
        </select>
      )}
      {line.reference && <p>参考来源　{line.reference}</p>}
      <div className={s.importRows}>
        <div>
          <span>动作</span>
          <span>加权组合</span>
          <span>行动频率</span>
        </div>
        {lineKeys.map((k) => {
          const total = weightedCombos(ranges[k]);
          const base =
            k === "defend" || k === "four"
              ? weightedCombos(ranges.open)
              : k === "last"
                ? weightedCombos(ranges.three)
                : 1326;
          const size =
            k === "open" || k === "three" || k === "four" ? sizes[k] : "";
          return (
            <div key={k}>
              <span>
                {seats[k]}{" "}
                {k === "call"
                  ? "跟开池"
                  : k === "defend"
                    ? "跟 3-bet"
                    : k === "last"
                      ? "跟 4-bet"
                      : slots[k][0]}{" "}
                {size}
              </span>
              <span>{total ? total.toFixed(2) : "空"}</span>
              <b>
                {total && base ? ((100 * total) / base).toFixed(2) + "%" : "—"}
              </b>
            </div>
          );
        })}
      </div>
      <small>频率按本席到达量计算。空范围不会自动补齐。</small>
      <p>
        将替换 {pair?.join(" 对 ") ?? "HU"}{" "}
        的本地范围、尺度和锚点。其他位置保持不变。
      </p>
      <footer>
        <button onClick={onClose}>取消</button>
        <button type="button" onClick={() => onApply(line)}>
          确认替换
        </button>
      </footer>
    </dialog>
  );
}
