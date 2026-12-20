import { useEffect, useRef, useState } from "react";
import { WorkbenchGuide } from "./WorkbenchGuide";
import { useProductAppearance } from "../../app/product-appearance";
import { createPortal } from "react-dom";
import type { ResidentView } from "../../../runtime/engines/resident-flop";
import { Board, Card, ComboCards } from "../../shared/ui";
import { connectAnalysis } from "./client";
import { effectiveStudyRanges } from "./range-text";
import { solverStreetMenus } from "./study-draft";
import { centibb } from "./river-tree-draft";
import type { StudyDraft } from "./study-templates";
import {
  riverBinary16Storage,
  riverBinary16MaxRounds,
  dcfrMaxRounds,
  checkpointStride,
} from "../../../contracts/solver/resident-worker-pin";
import s from "./ResidentFlopPanel.module.css";

const key = "riverline.resident.archive.v1";
function lastArchive() {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
const failures: Record<string, string> = {
  CUDA_SCHEDULE_UNAVAILABLE: "当前 GPU 引擎不支持该停止方式，请重新打开配置。",
  CUDA_SCHEDULE_MISMATCH: "实际算法、轮数或停止记录不符合请求，已拒绝结果。",
  CUDA_REOPEN_FAILED:
    "存档与当前引擎或原始输入不匹配，请使用创建它的版本重开。",
  CUDA_OVER_BUDGET:
    "显存不足，未转 CPU。请关闭占显存的应用、提高预算或手动缩小行动树。",
  CUDA_TIMEOUT: "超出时间上限，请调整时间或轮数。",
  CUDA_BUSY: "本地 GPU 正在处理其他请求，请稍后重试。",
  CUDA_UNSUPPORTED_RAISE:
    "请将各街加注设为不加注或一次普通加注（例如 60%）。不支持按深度指定全下。",
  CUDA_AVERAGE_STORAGE_UNAVAILABLE:
    "当前 GPU 工作进程不支持河牌均策半宽，未开始求解。",
  CUDA_AVERAGE_STORAGE_MISMATCH:
    "GPU 返回的存储模式或字节数不一致，未接受结果。",
  CUDA_BINARY_SIXTEEN_ROUND_LIMIT: "河牌均策半宽最多 256 轮。",
  CUDA_BUILD_MISMATCH: "本机 GPU 组件版本与配置不一致，已停止。",
  CUDA_WORKER_FAILED:
    "GPU 任务失败。请核对驱动、行动树或存档完整性。未切换为 CPU。",
  CUDA_INVALID_REQUEST: "输入或存档不可用，请检查范围、下注设置和计算预算。",
};
const fmt = (p: number) =>
  p > 0 && p < 0.0001 ? "<0.01%" : (p * 100).toFixed(2) + "%";
type Path = ResidentView["page"]["path"];
function settings(
  draft: StudyDraft,
  rounds: number,
  cap: number,
  binary16: boolean,
  dcfr: boolean,
  goal: string,
) {
  const roundLimit = binary16
    ? riverBinary16MaxRounds
    : dcfr
      ? dcfrMaxRounds
      : 512;
  if (goal && !(Number(goal) > 0 && Number(goal) <= 100))
    throw Error("半 NashConv 目标须大于 0 且不超过 100%。");
  const { board, ranges } = effectiveStudyRanges(
    draft.oop,
    draft.ip,
    draft.board,
  );
  if (board.length !== 3 || !["compressed", "general"].includes(draft.model))
    throw Error("仅支持翻牌起算，请选择多街菜单模型。");
  if (
    !Number.isInteger(rounds) ||
    rounds < 1 ||
    rounds > roundLimit ||
    !Number.isInteger(cap) ||
    cap < 1 ||
    cap > 10240
  )
    throw Error(`请输入 1–${roundLimit} 轮、1–10240 MiB 的预算。`);
  return {
    profile: dcfr ? "resident-flop-dcfr/1" : "resident-flop-cfr-plus/1",
    ...(goal ? { targetHalfPct: Number(goal) } : {}),
    minBetCbb: 100,
    ...(binary16 ? { averageStorage: riverBinary16Storage } : {}),
    vramCapBytes: cap * 1048576,
    input: {
      schemaVersion: 8,
      caseId: "resident-flop",
      board,
      pot: centibb(draft.pot),
      stack: centibb(draft.stack),
      ranges: ranges.map(({ weights }) =>
        Object.fromEntries(
          Object.entries(weights).map(([combo, w]) => [combo, w / 10000]),
        ),
      ),
      streetMenus: solverStreetMenus(draft),
      locks: [],
      limits: {
        maxSeconds: Number(draft.maxSeconds),
        maxIterations: rounds,
        targetExploitability: 0,
        maxMemoryBytes: 2147483648,
      },
    },
  };
}
export function ResidentFlopPanel({
  draft,
  disabled,
}: {
  draft: StudyDraft;
  disabled: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { night } = useProductAppearance();
  const [view, setView] = useState<ResidentView>(),
    [cap, setCap] = useState("4096"),
    [binary16Available, setBinary16Available] = useState(false),
    [mainline, setMainline] = useState(false),
    [dcfr, setDcfr] = useState(false),
    [goal, setGoal] = useState(""),
    [binary16, setBinary16] = useState(false),
    [rounds, setRounds] = useState("64"),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [offset, setOffset] = useState(0),
    [latest, setLatest] = useState(lastArchive);
  useEffect(() => {
    let current = true;
    void connectAnalysis()
      .then((c) => {
        if (current) {
          setBinary16Available(c.residentRiverBinary16 === true);
          setMainline(c.residentDcfr === true);
        }
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, []);
  const page = view?.page;
  async function submit(
    op: "solve" | "query" | "plan",
    path: Path = [],
    start = 0,
    reopen = false,
  ) {
    if (busy) return;
    setBusy(true);
    setMessage(
      op === "plan"
        ? "正在估算行动树和显存…"
        : op === "solve"
          ? "预检显存 → 全常驻计算 → 校验存档…"
          : "正在读取已校验的策略…",
    );
    try {
      const { token, residentFlop } = await connectAnalysis();
      if (!residentFlop) throw Error("当前工作区没有 GPU 后端。");
      const saved = reopen ? JSON.parse(latest ?? "null") : view;
      const body =
        op !== "query"
          ? {
              op,
              request: settings(
                draft,
                Number(rounds),
                Number(cap),
                binary16,
                dcfr,
                goal,
              ),
            }
          : { op, id: saved?.id, manifest: saved?.manifest, path, start };
      const res = await fetch("/api/analysis/resident-flop", {
        method: "POST",
        headers: {
          "X-Riverline-Session": token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });
      const result = await res.json();
      if (!res.ok)
        throw Error(
          failures[result.code] ?? "无法完成 GPU 请求。没有切换到其他后端。",
        );
      if (op === "plan") {
        setMessage(
          result.nodes.toLocaleString() +
            " 节点 · 预计需 " +
            result.requiredMiB.toLocaleString() +
            " MiB 显存（含运行余量） · 策略数据约 " +
            result.archiveMiB.toLocaleString() +
            " MiB。" +
            (result.requiredMiB > Number(cap)
              ? "超过当前显存上限。"
              : "实际可用量以启动预检为准。"),
        );
        return;
      }
      setView(result);
      setOffset(start);
      setMessage("");
      const anchor = JSON.stringify({
        id: result.id,
        manifest: result.manifest,
      });
      setLatest(anchor);
      try {
        localStorage.setItem(key, anchor);
      } catch {
        setMessage("浏览器未允许保留重开记录。");
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "无法读取本机服务。");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          if (!busy) {
            setView(undefined);
            setMessage("");
          }
          dialog.current?.showModal();
        }}
      >
        GPU 试算 · Beta
      </button>
      {createPortal(
        <dialog
          ref={dialog}
          aria-label="全常驻 GPU 试算"
          className={s.sheet}
          data-night={night || undefined}
          onCancel={(e) => {
            if (busy) e.preventDefault();
          }}
        >
          <header>
            <strong>
              GPU 试算{" "}
              <small>
                Beta · {view?.algorithm ?? (dcfr ? "DCFR" : "CFR+")}
              </small>
            </strong>
            <button
              disabled={busy}
              type="button"
              onClick={() => dialog.current?.close()}
            >
              关闭
            </button>
          </header>
          {!view ? (
            <>
              <p>
                翻牌起算 · 无抽水 · 每街最多一次普通加注 · 跟平后 SPR ≤ 1.5
                时额外允许全下
              </p>
              <fieldset
                className={s.options}
                disabled={busy}
                onChange={() => setMessage("")}
              >
                {mainline && (
                  <label>
                    求解算法
                    <select
                      aria-label="GPU 求解算法"
                      value={dcfr ? "DCFR" : "CFR+"}
                      onChange={(e) => setDcfr(e.target.value === "DCFR")}
                    >
                      <option>CFR+</option>
                      <option>DCFR</option>
                    </select>
                  </label>
                )}
                <label>
                  {goal ? "轮数上限" : "固定轮数"}
                  <input
                    type="number"
                    aria-label={goal ? "GPU 轮数上限" : "GPU 固定轮数"}
                    min={1}
                    max={
                      binary16
                        ? riverBinary16MaxRounds
                        : dcfr
                          ? dcfrMaxRounds
                          : 512
                    }
                    value={rounds}
                    onChange={(e) => setRounds(e.target.value)}
                  />
                </label>
                <label>
                  显存上限 · MiB
                  <input
                    type="number"
                    aria-label="GPU 显存上限"
                    min={1}
                    max={10240}
                    value={cap}
                    onChange={(e) => setCap(e.target.value)}
                  />
                </label>
                {mainline && (
                  <label>
                    半 NashConv · 底池 %
                    <input
                      type="number"
                      aria-label="GPU 半 NashConv 目标"
                      min={0}
                      max={100}
                      step="any"
                      placeholder="留空跑满"
                      value={goal}
                      onChange={(e) => setGoal(e.target.value)}
                    />
                  </label>
                )}
              </fieldset>
              <p>
                限时 {draft.maxSeconds} 秒 ·{" "}
                {goal && Number(rounds) > checkpointStride(Number(rounds))
                  ? "每 " +
                    checkpointStride(Number(rounds)) +
                    " 轮及末轮检查，首次达到目标即停"
                  : goal
                    ? "末轮检查目标"
                    : "按设定轮数运行"}{" "}
                · 不自动切换 CPU
              </p>
              {binary16Available && (
                <div className={s.precision}>
                  <label>
                    <input
                      type="checkbox"
                      checked={binary16}
                      disabled={busy}
                      onChange={(e) => setBinary16(e.target.checked)}
                    />
                    河牌均策半宽
                  </label>
                  <small>最多 {riverBinary16MaxRounds} 轮</small>
                </div>
              )}
              <div className={s.actions}>
                {mainline && (
                  <button disabled={busy} onClick={() => void submit("plan")}>
                    仅估算显存
                  </button>
                )}
                <button
                  disabled={busy}
                  className={s.primary}
                  onClick={() => void submit("solve")}
                >
                  预检并用 GPU 求解
                </button>
                {latest && (
                  <button
                    disabled={busy}
                    onClick={() => void submit("query", [], 0, true)}
                  >
                    重开上次 GPU 存档
                  </button>
                )}
                <WorkbenchGuide topic="gpu" label="试算说明" />
              </div>
            </>
          ) : null}
          {view && page && (
            <>
              <div className={s.bar}>
                <Board cards={page.board} small />
                <span>
                  {view.rounds}
                  {view.targetHalfPct != null ? " / " + view.roundLimit : ""} 轮
                  · {view.nodes.toLocaleString()} 节点 · 峰值{" "}
                  {(view.peak / 1048576).toFixed(1)} MiB ·{" "}
                  {view.averageStorage === riverBinary16Storage
                    ? "河牌均策半宽"
                    : "FP32"}
                </span>
              </div>
              <p>
                半 NashConv {Number(view.halfPct.toPrecision(5))}% 根底池 ·{" "}
                {view.targetHalfPct == null
                  ? "固定轮数完成"
                  : "目标 " +
                    view.targetHalfPct +
                    "% · " +
                    (view.stopReason === "gpu-checkpoint-target"
                      ? "检查点达到目标"
                      : "轮数用尽，未达目标")}
              </p>
              <div className={s.actions}>
                <button
                  disabled={busy || !page.path.length}
                  onClick={() => void submit("query", page.path.slice(0, -1))}
                >
                  上一步
                </button>
                <button
                  disabled={busy || !page.path.length}
                  onClick={() => void submit("query")}
                >
                  回到翻牌
                </button>
                <strong>
                  {page.kind === "decision"
                    ? (page.actor === 0 ? "OOP" : "IP") + " 行动"
                    : page.kind === "chance"
                      ? "选择公共牌"
                      : page.reason === "fold"
                        ? "弃牌结束"
                        : "摊牌"}
                </strong>
                <span>路径概率 {fmt(page.absoluteReach)}</span>
              </div>
              {page.kind === "chance" && (
                <div className={s.grid}>
                  {page.deals.map((card) => (
                    <button
                      key={card}
                      aria-label={"发牌 " + card}
                      disabled={busy}
                      onClick={() =>
                        void submit("query", [
                          ...page.path,
                          { kind: "deal", card },
                        ])
                      }
                    >
                      <Card card={card} small />
                    </button>
                  ))}
                </div>
              )}
              {page.kind === "decision" && (
                <>
                  <div className={s.scroll}>
                    <table>
                      <thead>
                        <tr>
                          <th>组合</th>
                          <th>自身到达</th>
                          {page.actions.map((a, index) => (
                            <th key={index}>
                              <button
                                disabled={busy}
                                onClick={() =>
                                  void submit("query", [
                                    ...page.path,
                                    { kind: "action", index },
                                  ])
                                }
                              >
                                {a.jam
                                  ? "全下"
                                  : {
                                      check: "过牌",
                                      call: "跟注",
                                      fold: "弃牌",
                                      "bet-to": "下注",
                                      "raise-to": "加至",
                                    }[a.kind]}
                                {a.toCbb ? " " + a.toCbb / 100 + " bb" : ""}
                              </button>
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {page.rows.map((r) => (
                          <tr key={r.combo}>
                            <td>
                              <ComboCards combo={r.combo} />
                            </td>
                            <td>{r.strategy ? fmt(r.reach) : "阻挡"}</td>
                            {page.actions.map((_, i) => (
                              <td key={i}>
                                {r.strategy &&
                                r.reach > 0 &&
                                r.compatibleMass > 0
                                  ? fmt(r.strategy[i])
                                  : "—"}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {page.counts[page.actor] > 100 && (
                    <div className={s.actions}>
                      <button
                        disabled={busy || offset === 0}
                        onClick={() =>
                          void submit("query", page.path, offset - 100)
                        }
                      >
                        上一页
                      </button>
                      {offset + 1}–{offset + page.rows.length} /{" "}
                      {page.counts[page.actor]}
                      <button
                        disabled={
                          busy || offset + 100 >= page.counts[page.actor]
                        }
                        onClick={() =>
                          void submit("query", page.path, offset + 100)
                        }
                      >
                        下一页
                      </button>
                    </div>
                  )}
                </>
              )}
            </>
          )}
          {message && (
            <p role="status" className={s.status}>
              {message}
            </p>
          )}
          <footer>
            GPU 检查值未经独立复算，不能证明收敛 · 暂无逐手 EV / EQ
          </footer>
        </dialog>,
        document.body,
      )}
    </>
  );
}
