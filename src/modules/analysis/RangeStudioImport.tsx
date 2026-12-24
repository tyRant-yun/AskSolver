import { setupDiagnostic, setupLabel } from "../../i18n/study-setup";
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
      if (file.size > 1024 * 1024) throw Error(setupLabel("范围 JSON 不能超过 1 MiB"));
      const next = readRangeStudio(await file.text());
      if (current === request.current) setPreview(next);
    } catch (e) {
      if (current === request.current)
        setError(e instanceof Error ? e.message : setupLabel("文件读取失败"));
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
      <summary>{setupLabel("导入单方范围 JSON")}</summary>
      <div>
        <button type="button" onClick={() => picker.current?.click()}>{setupLabel("选择范围 JSON")}</button>
        <WorkbenchGuide topic="ranges" label={setupLabel("范围格式")} />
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
          <span role="alert">{setupDiagnostic(error || boardError)}</span>
        )}
        {preview && effective && (
          <>
            <span role="status">{setupLabel("模拟 · ")}{preview.kind} {amount(preview.coverage)}{setupLabel("% · 有效组合")}{" "}
              {effective.effectiveCount} / {effective.inputCount}{setupLabel(" · 有效加权")}{" "}
              {amount(effective.live)}
            </span>
            {effective.effectiveCount === 0 ? (
              <span role="alert">{setupLabel("当前公共牌已排除全部组合")}</span>
            ) : (
              <button
                type="button"
                onClick={() => {
                  onApply(preview.weights);
                  setPreview(undefined);
                  setFileName("");
                }}
              >{setupLabel("应用到 ")}{label}
              </button>
            )}
          </>
        )}
      </div>
    </details>
  );
}
