import { useRef, useState } from "react";
import { WorkbenchGuide } from "./WorkbenchGuide";
import { readRangeStudio } from "./range-studio";
import { describeRange } from "./range-builder-model";
import { amount } from "./RangeBuilderControls";
import s from "./RangeInput.module.css";

export function RangeStudioImport({
  label,
  board,
  onApply,
}: {
  label: string;
  board: string[];
  onApply: (next: Record<string, number>) => void;
}) {
  const [preview, setPreview] = useState<ReturnType<typeof readRangeStudio>>();
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState("");
  const request = useRef(0);
  const picker = useRef<HTMLInputElement>(null);

  async function read(file: File) {
    const current = ++request.current;
    setPreview(undefined);
    setFileName(file.name);
    setError("");
    try {
      if (file.size > 1024 * 1024) throw Error("范围 JSON 不能超过 1 MiB");
      const next = readRangeStudio(await file.text());
      if (current === request.current) setPreview(next);
    } catch (e) {
      if (current === request.current)
        setError(e instanceof Error ? e.message : "文件读取失败");
    }
  }

  let effective: ReturnType<typeof describeRange> | undefined,
    boardError = "";
  if (preview) {
    try {
      effective = describeRange(preview.weights, board);
    } catch (e) {
      boardError = String(e);
    }
  }
  return (
    <details className={s.studio}>
      <summary>导入 Range Studio</summary>
      <div>
        <button type="button" onClick={() => picker.current?.click()}>
          选择范围 JSON
        </button>
        <WorkbenchGuide topic="ranges" label="范围格式" />
        {fileName && (
          <span className={s.fileName} title={fileName}>
            {fileName}
          </span>
        )}
        <input
          hidden
          type="file"
          ref={picker}
          aria-label={label + " Range Studio JSON"}
          accept=".json,application/json"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void read(file);
          }}
        />
        {(error || boardError) && (
          <span role="alert">{error || boardError}</span>
        )}
        {preview && effective && (
          <>
            <span role="status">
              模拟 · {preview.kind} {amount(preview.coverage)}% · 有效组合{" "}
              {effective.effectiveCount} / {effective.inputCount} · 有效加权{" "}
              {amount(effective.live)}
            </span>
            {effective.effectiveCount === 0 ? (
              <span role="alert">当前公共牌已排除全部组合</span>
            ) : (
              <button
                type="button"
                onClick={() => {
                  onApply(preview.weights);
                  setPreview(undefined);
                  setFileName("");
                }}
              >
                应用到 {label}
              </button>
            )}
          </>
        )}
      </div>
    </details>
  );
}
