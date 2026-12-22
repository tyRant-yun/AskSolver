import { useEffect, useRef, useState } from "react";
import { WorkbenchGuide } from "./WorkbenchGuide";
import { ResidentProgressPanel } from "./ResidentProgress";
import type {
  ResidentProgress,
  ProgressSink,
} from "../../../runtime/engines/resident-progress";
import { useProductAppearance } from "../../app/product-appearance";
import { createPortal } from "react-dom";
import type {
  ResidentView,
  ResidentCatalog,
} from "../../../runtime/engines/resident-flop";
import { Board } from "../../shared/ui";
import { connectAnalysis } from "./client";
import { effectiveStudyRanges, parseRange } from "./range-text";
import { solverStreetMenus } from "./study-draft";
import { centibb } from "./river-tree-draft";
import type { StudyDraft } from "./study-templates";
import {
  dcfrMaxRounds,
  checkpointStride,
} from "../../../contracts/solver/resident-worker-pin";
import s from "./ResidentFlopPanel.module.css";

export type ResidentKey = Pick<ResidentView, "id" | "manifest">;
export async function residentRequest<T>(
  body: unknown,
  onProgress?: ProgressSink,
): Promise<T> {
  const { token, residentFlop } = await connectAnalysis();
  if (!residentFlop) throw Error("当前工作区没有 GPU 后端。");
  const res = await fetch("/api/analysis/resident-flop", {
    method: "POST",
    headers: {
      Accept: onProgress ? "application/x-ndjson" : "application/json",
      "X-Riverline-Session": token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (
    onProgress &&
    res.ok &&
    res.body &&
    res.headers.get("content-type")?.includes("application/x-ndjson")
  ) {
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "";
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += value;
        let end;
        while ((end = buffer.indexOf("\n")) >= 0) {
          const event = JSON.parse(buffer.slice(0, end));
          buffer = buffer.slice(end + 1);
          if (event.code) throw Error(failures[event.code] ?? "GPU 求解失败。");
          if (event.progress) onProgress(event.progress);
          if (event.result) return event.result;
        }
      }
      throw Error("GPU 进度连接中断，请稍后查看研究存档。");
    } finally {
      reader.releaseLock();
    }
  }
  const result = await res.json();
  if (!res.ok)
    throw Error(
      failures[result.code] ?? "无法完成 GPU 请求，请检查存档和输入。",
    );
  return result;
}
const failures: Record<string, string> = {
  CUDA_EXPORT_FAILED: "导出未完成，请检查工作区可用空间。",
  CUDA_ATTRIBUTION_LIMIT: "归因遍历超出节点预算。",
  CUDA_ATTRIBUTION_EMPTY: "当前策略下没有到达该行动或河牌的组合。",
  CUDA_ATTRIBUTION_INVALID: "终局概率或 EV 合计与固定策略不符，未显示结果。",
  CUDA_EVAL_UNAVAILABLE: "当前运行环境缺少 GPU 研究求值组件。",
  CUDA_EVAL_DISK: "磁盘空间不足，未生成 EV。原策略已保留。",
  CUDA_EVAL_FAILED: "无法生成 EV，请检查求值组件和磁盘空间。原策略已保留。",
  CUDA_EVAL_BINDING_FAILED: "EV 与原始策略不匹配，已拒绝载入。",
  CUDA_ARCHIVE_OUTDATED:
    "旧 GPU 存档未通过当前版本校验，请使用原局面重新求解。",
  CUDA_QUERY_BINDING_FAILED: "策略与节点路径不一致，已停止读取。",
  CUDA_SCHEDULE_UNAVAILABLE: "当前 GPU 引擎不支持该停止方式，请重新打开配置。",
  CUDA_SCHEDULE_MISMATCH: "实际算法、轮数或停止记录不符合请求，已拒绝结果。",
  CUDA_REOPEN_FAILED: "存档与原始输入不匹配或文件不完整，无法读取。",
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
export function residentRanges(draft: StudyDraft) {
  return [draft.oop, draft.ip].map((text) =>
    Object.fromEntries(
      Object.entries(parseRange(text))
        .filter(([, w]) => w > 0)
        .map(([combo, w]) => [combo, w / 10000]),
    ),
  );
}
export function residentSettings(
  draft: StudyDraft,
  rounds: number,
  cap: number,
  dcfr: boolean,
  goal: string,
) {
  const roundLimit = dcfr ? dcfrMaxRounds : 512;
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
  onOpen,
}: {
  draft: StudyDraft;
  disabled: boolean;
  onOpen: (key: ResidentKey) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [running, setRunning] = useState<{
    started: number;
    state: ResidentProgress;
  }>();
  const { night } = useProductAppearance();
  const [archives, setArchives] = useState<ResidentCatalog>([]),
    [source, setSource] = useState<ResidentCatalog[number]>(),
    [cap, setCap] = useState("4096"),
    [mainline, setMainline] = useState(false),
    [dcfr, setDcfr] = useState(false),
    [goal, setGoal] = useState(""),
    [rounds, setRounds] = useState("64"),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [denied, setDenied] = useState("");
  useEffect(() => {
    let current = true;
    void connectAnalysis()
      .then((c) => {
        if (current) {
          setMainline(c.residentDcfr === true);
          setDcfr(c.residentDcfr === true);
        }
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, []);

  function open(key: ResidentKey) {
    dialog.current?.close();
    onOpen({ id: key.id, manifest: key.manifest });
  }
  const config = JSON.stringify([source?.id, draft, cap, rounds, goal, dcfr]);
  async function submit(op: "plan" | "solve") {
    if (busy) return;
    setBusy(true);
    setMessage(op === "plan" ? "正在检查行动树和可用显存…" : "");
    try {
      const request = source
        ? {
            id: source.id,
            manifest: source.manifest,
            rounds: Number(rounds),
            vramCapBytes: Number(cap) * 1048576,
            ...(goal ? { targetHalfPct: Number(goal) } : {}),
            profile: dcfr ? "resident-flop-dcfr/1" : "resident-flop-cfr-plus/1",
            maxSeconds: 180,
          }
        : residentSettings(draft, Number(rounds), Number(cap), dcfr, goal);
      if (op === "plan") {
        const r = await residentRequest<{
          supported: boolean;
          nodes: number;
          requiredMiB: number;
          availableMiB: number;
          archiveMiB: number;
        }>({ op, request });
        setDenied(r.supported ? "" : config);
        setMessage(
          (r.supported ? "显存预检通过" : "显存不足，请提高预算或缩小树") +
            " · " +
            r.nodes.toLocaleString() +
            " 节点 · 需要 " +
            r.requiredMiB +
            " MiB（含运行余量） · 可用 " +
            r.availableMiB +
            " MiB · 策略约 " +
            r.archiveMiB +
            " MiB",
        );
      } else {
        const started = performance.now();
        const update = (state: ResidentProgress) =>
          setRunning({ started, state });
        update({ stage: "preflight", rounds: 0, limit: Number(rounds) });
        open(
          await residentRequest<ResidentKey>(
            {
              op,
              request,
              originalRanges: source ? undefined : residentRanges(draft),
            },
            update,
          ),
        );
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "GPU 请求失败。");
    } finally {
      setRunning(undefined);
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
            setSource(undefined);
            setArchives([]);
            void residentRequest<ResidentCatalog>({ op: "catalog" })
              .then(setArchives)
              .catch(() => setMessage("未能读取 GPU 存档列表。"));
            setMessage("");
            setDenied("");
          }
          dialog.current?.showModal();
        }}
      >
        GPU 研究 · Beta
      </button>
      {createPortal(
        <dialog
          ref={dialog}
          aria-label="全常驻 GPU 研究"
          className={s.sheet}
          data-night={night || undefined}
          onCancel={(e) => {
            if (busy) e.preventDefault();
          }}
        >
          <header>
            <strong>
              GPU 研究 <small>Beta · {dcfr ? "DCFR" : "CFR+"}</small>
            </strong>
            <button
              disabled={busy}
              type="button"
              onClick={() => dialog.current?.close()}
            >
              关闭
            </button>
          </header>

          <p>
            翻牌起算 · 无抽水 · 每街最多一次普通加注 · 跟平后 SPR ≤ 1.5
            时额外允许全下
          </p>
          {source && (
            <div className={s.actions}>
              <Board cards={source.board} small />
              <span>
                旧档输入 · 底池 {source.pot / 100} bb · 后手{" "}
                {source.stack / 100} bb · OOP {source.counts[0]} / IP{" "}
                {source.counts[1]}
              </span>
              <button
                disabled={busy}
                onClick={() => {
                  setSource(undefined);
                  setMessage("");
                }}
              >
                使用当前局面
              </button>
            </div>
          )}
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
                max={dcfr ? dcfrMaxRounds : 512}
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
            限时 {source ? 180 : draft.maxSeconds} 秒 ·{" "}
            {goal && Number(rounds) > checkpointStride(Number(rounds))
              ? "每 " +
                checkpointStride(Number(rounds)) +
                " 轮及末轮检查，首次达到目标即停"
              : goal
                ? "末轮检查目标"
                : "按设定轮数运行"}{" "}
            · 不自动切换 CPU
          </p>
          {!mainline && <p role="alert">请更新 GPU 引擎后再求解或重算旧档。</p>}
          <div className={s.actions}>
            {mainline && (
              <button disabled={busy} onClick={() => void submit("plan")}>
                预检显存
              </button>
            )}
            <button
              disabled={busy || !mainline || denied === config}
              className={s.primary}
              onClick={() => void submit("solve")}
            >
              预检并用 GPU 求解
            </button>

            <WorkbenchGuide topic="gpu" label="求解说明" />
          </div>
          {running && <ResidentProgressPanel {...running} />}
          {message && (
            <p role="status" className={s.status}>
              {message}
            </p>
          )}
          {!running && archives.length > 0 && (
            <section className={s.archives} aria-label="GPU 研究存档">
              <strong>GPU 研究存档</strong>
              {archives.map((a) => (
                <button
                  key={a.id}
                  disabled={busy || !mainline}
                  onClick={() => {
                    if (a.compatible) return open(a);
                    setSource(a);
                    setDcfr(a.algorithm === "DCFR");
                    setGoal(a.target === null ? "" : String(a.target));
                    setRounds(String(a.limit));
                    setCap(String(a.cap));
                    setMessage(
                      "已载入原局面和三街菜单。重算会生成新档，保留旧档。",
                    );
                  }}
                >
                  <Board cards={a.board} small />
                  <span>
                    {a.algorithm} · {a.rounds} 轮
                  </span>
                  <time>{new Date(a.mtimeMs).toLocaleString()}</time>
                  <b>{a.compatible ? "进入研究 →" : "旧版 · 复用输入"}</b>
                </button>
              ))}
            </section>
          )}
          <footer>
            GPU 检查值不能证明收敛 · 工作台按双方到达范围计算摊牌权益
          </footer>
        </dialog>,
        document.body,
      )}
    </>
  );
}
