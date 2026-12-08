import { useEffect, useState } from "react";
import type { StudyRecord } from "./study-library";
import type { RealTool } from "./real-domain";

export function StudyLibraryPanel({
  current,
  name,
  onName,
  onSave,
  onNew,
  call,
}: {
  current?: StudyRecord;
  name: string;
  onName: (name: string) => void;
  onSave: (copy: boolean) => Promise<void>;
  onNew: () => void;
  call: <T>(tool: RealTool, input?: Record<string, unknown>) => Promise<T>;
}) {
  const [studies, setStudies] = useState<StudyRecord[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    call<StudyRecord[]>("real_study_list")
      .then((v) => {
        if (active) setStudies(v);
      })
      .catch((e) => {
        if (active) setError(String(e));
      });
    return () => {
      active = false;
    };
  }, [current?.id, current?.version, call]);
  async function save(copy: boolean) {
    setBusy(true);
    setError("");
    try {
      await onSave(copy);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-label="独立研究目录">
      <h2>独立研究</h2>
      <p>
        自行配置双方范围与树，真实求解并保存。研究结果不会自动用于 Bot
        或训练评分。
      </p>
      <button onClick={onNew}>新建研究</button>
      <label>
        研究名称{" "}
        <input
          aria-label="研究名称"
          value={name}
          maxLength={200}
          onChange={(e) => onName(e.target.value)}
        />
      </label>
      <button disabled={busy || !name.trim()} onClick={() => void save(false)}>
        保存研究
      </button>
      <button disabled={busy || !name.trim()} onClick={() => void save(true)}>
        复制为自定义研究
      </button>
      {current && (
        <p>
          已保存版本 {current.version} ·{" "}
          {new Date(current.updated).toLocaleString("zh-CN")}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <details>
        <summary>打开研究库（{studies.length}）</summary>
        {studies.length === 0 && (
          <p>尚无保存的独立研究。可从下方研究案例或已有固定解开始。</p>
        )}
        {studies.map((v) => (
          <p key={v.id}>
            <a href={`/solver/real?study=${encodeURIComponent(v.id)}`}>
              {v.name}
            </a>{" "}
            ·{" "}
            {v.input.view
              ? "固定解可浏览"
              : v.input.jobId
                ? "已提交作业"
                : "草稿待计算"}{" "}
            · v{v.version}
          </p>
        ))}
      </details>
    </section>
  );
}
