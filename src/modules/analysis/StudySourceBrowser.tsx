import s from "./StudyLibraryPanel.module.css";
import { useEffect, useRef, useState } from "react";
import type {
  listStudySources,
  queryStudySource,
} from "../../../runtime/analysis/study-sources";
import type { RealTool } from "./real-domain";
import { actionLabel } from "./action-label";
import { Board } from "../../shared/ui";

type Sources = ReturnType<typeof listStudySources>;
type SourceResult = Awaited<ReturnType<typeof queryStudySource>>;
export function StudySourceBrowser({
  call,
}: {
  call: <T>(tool: RealTool, input?: Record<string, unknown>) => Promise<T>;
}) {
  const [sources, setSources] = useState<Sources>([]);
  const [selected, setSelected] = useState("");
  const [path, setPath] = useState<number[]>([0]);
  const [combo, setCombo] = useState("AhAs");
  const [childStart, setChildStart] = useState(0);
  const [result, setResult] = useState<SourceResult>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const ticket = useRef(0);
  useEffect(() => {
    let active = true;
    call<Sources>("real_study_sources")
      .then((v) => {
        if (active) setSources(v);
      })
      .catch((e) => {
        if (active) setError(String(e));
      });
    return () => {
      active = false;
    };
  }, [call]);
  useEffect(() => {
    const id = ++ticket.current;
    setResult(undefined);
    setError("");
    if (!selected || !/^(?:[2-9TJQKA][cdhs]){2}$/.test(combo)) {
      setBusy(false);
      return;
    }
    setBusy(true);
    void (async () => {
      try {
        for (let attempt = 0; ticket.current === id; attempt++) {
          try {
            const value = await call<SourceResult>("real_study_source_query", {
              sourceId: selected,
              path,
              combo,
              childStart,
            });
            if (ticket.current === id) setResult(value);
            return;
          } catch (e) {
            if (ticket.current !== id) return;
            if (!String(e).includes("RESOURCE_LIMIT") || attempt >= 20) throw e;
            await new Promise((resolve) => setTimeout(resolve, 150));
          }
        }
      } catch (e) {
        if (ticket.current === id) setError(String(e));
      } finally {
        if (ticket.current === id) setBusy(false);
      }
    })();
    return () => {
      ++ticket.current;
    };
  }, [selected, JSON.stringify(path), combo, childStart, call]);
  return (
    <details className={s.source} aria-label="已有来源库">
      <summary>已有来源库（只读）</summary>
      {sources.map((v) => (
        <p key={v.id}>
          <button
            disabled={v.status === "missing"}
            onClick={() => {
              setPath([0]);
              setSelected(v.id);
              setChildStart(0);
            }}
          >
            {v.name}
          </button>{" "}
          · {v.status === "missing" ? "原件缺失" : "文件存在，打开时校验哈希"}
          <br />
          SHA256 {v.sha256} · {v.depthBb}bb · 费用未知 · 候选频率，未认证
        </p>
      ))}
      {selected && (
        <>
          <label>
            来源观察组合{" "}
            <input
              aria-label="来源观察组合"
              value={combo}
              maxLength={4}
              onChange={(e) => setCombo(e.target.value)}
            />
          </label>
          <button
            onClick={() => {
              setPath([0]);
              setChildStart(0);
            }}
          >
            来源起点
          </button>
          <button
            disabled={path.length === 0}
            onClick={() => {
              setPath(path.slice(0, -1));
              setChildStart(0);
            }}
          >
            来源上一节点
          </button>
          <p>
            路径 {path.join(" / ")} · 同源原始节点。候选策略未认证；EQ /
            行动EV缺失，保存中的原始缓存不具备这些指标的合同。
          </p>
        </>
      )}
      {busy && <p role="status">正在校验来源并读取节点…</p>}
      {error && <p role="alert">{error}</p>}
      {result && (
        <div aria-label="来源节点">
          <Board cards={result.node.board} small />
          <p>
            哈希已验证并实际查询 · {result.node.position} ·{" "}
            {result.node.strategyStorage} · 底池 {result.node.potBb.toFixed(2)}{" "}
            bb · 后手 {result.node.stackBb.map((v) => v.toFixed(2)).join(" / ")}{" "}
            bb
          </p>
          <table>
            <thead>
              <tr>
                <th>行动/分支</th>
                <th>{result.combo} 候选频率</th>
              </tr>
            </thead>
            <tbody>
              {result.node.children.map((v) => (
                <tr key={v.child}>
                  <td>
                    <button
                      onClick={() => {
                        setPath([...path, v.child]);
                        setChildStart(0);
                      }}
                    >
                      {actionLabel(v.action)} · 分支 {v.child + 1}
                    </button>
                  </td>
                  <td>
                    {v.candidateProbability == null
                      ? "未保存/不可用"
                      : `${(100 * v.candidateProbability).toFixed(4)}%`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {result.node.nextChildStart !== null && (
            <button onClick={() => setChildStart(result.node.nextChildStart!)}>
              下一页来源分支
            </button>
          )}
          {childStart > 0 && (
            <button onClick={() => setChildStart(0)}>第一页来源分支</button>
          )}
        </div>
      )}
    </details>
  );
}
