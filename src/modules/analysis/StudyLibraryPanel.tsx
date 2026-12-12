import s from "./StudyLibraryPanel.module.css";
import { useEffect, useState } from "react";
import type {
  StudyRecord,
  StudyCatalogEntry,
  StudyCatalogPage,
} from "./study-library";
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
  const [studies, setStudies] = useState<StudyCatalogEntry[]>([]);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    call<StudyCatalogPage>("real_study_list")
      .then((v) => {
        if (active) {
          setStudies(v.items);
          setNextOffset(v.nextOffset);
          setTotal(v.total);
        }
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
    <section className={s.panel} aria-label="独立研究目录">
      <h2>独立研究</h2>
      <p>
        自行配置双方范围与树，真实求解并保存。研究结果不会自动用于 Bot
        或训练评分。
      </p>
      <div className={s.controls}>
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
        <button
          disabled={busy || !name.trim()}
          onClick={() => void save(false)}
        >
          保存研究
        </button>
        <button disabled={busy || !name.trim()} onClick={() => void save(true)}>
          复制为自定义研究
        </button>
      </div>
      {current && (
        <p>
          已保存版本 {current.version} ·{" "}
          {new Date(current.updated).toLocaleString("zh-CN")}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <details open>
        <summary>打开研究库（{total}）</summary>
        {studies.length === 0 && (
          <p>尚无保存的独立研究。可从下方研究案例或已有固定解开始。</p>
        )}
        {studies.map((v) => (
          <article className="hu-saved-entry" key={v.id}>
            <a href={`/solver/real?study=${encodeURIComponent(v.id)}`}>
              {v.name}
            </a>{" "}
            ·{" "}
            {
              {
                solution: "固定解可浏览",
                job: "已提交作业",
                draft: "草稿待计算",
                "missing-artifact": "原生制品缺失",
              }[v.status]
            }{" "}
            · v{v.version}
            <small style={{ display: "block" }}>
              HU NLHE · OOP / IP · 无抽水 ·{" "}
              {v.catalog.stack === undefined
                ? "未固定输入"
                : `有效后手 ${v.catalog.stack / 100} bb，根底池 ${v.catalog.pot! / 100} bb`}{" "}
              · {v.catalog.quality}
            </small>
            <small>{v.catalog.missing.join("；")}</small>
            <details>
              <summary>输入、行动树与引擎版本</summary>
              <small style={{ display: "block", overflowWrap: "anywhere" }}>
                输入 {v.catalog.inputHash ?? "待固定"} · 树{" "}
                {v.catalog.treeHash ?? "待固定"} · 型号{" "}
                {v.catalog.queryModel ?? "待计算"} · 引擎{" "}
                {v.catalog.engineCommit ?? "待计算"}
              </small>
            </details>
          </article>
        ))}
        {nextOffset !== null && (
          <button
            onClick={() =>
              void call<StudyCatalogPage>("real_study_list", {
                offset: nextOffset,
              })
                .then((v) => {
                  setStudies([...studies, ...v.items]);
                  setNextOffset(v.nextOffset);
                })
                .catch((e) => setError(String(e)))
            }
          >
            加载更多研究
          </button>
        )}
      </details>
    </section>
  );
}
