import { useEffect, useId, useRef, useState } from "react";
import { Board } from "../../shared/ui";
import type { RealJob, RealSolution } from "./real-domain";
import type { PlannableFlop } from "./HuFlopBatchPreview";
import {
  loadFlopMother,
  prepareFlopJob,
  type FlopJobBudget,
  type FlopReportCall,
} from "./flop-report-prepare";
import {
  applyFlopJob,
  flopBoardKey,
  nextFlopBoard,
  parseFlopBatch,
  type BatchBoard,
  type FlopBatch,
} from "./flop-batch-plan";

const statusNames = {
  saved: "已有固定解",
  blocked: "零覆盖，跳过",
  "failed-preflight": "预检失败",
  ready: "未提交",
  sending: "提交待核对",
  running: "已提交",
  completed: "已完成",
  cancelled: "已取消",
  failed: "求解失败或中断",
} as const;
const delay = () => new Promise<void>((resolve) => setTimeout(resolve, 500));
export function HuFlopBatchRunner({
  solution,
  call,
  candidates,
  disabled,
  onBusy,
  onResults,
}: {
  solution: RealSolution;
  call: FlopReportCall;
  candidates?: PlannableFlop[];
  disabled: boolean;
  onBusy: (busy: boolean) => void;
  onResults: (ids: string[]) => void;
}) {
  const anchor = solution.ref.contentHash;
  const storageKey = "riverline:flop-batch:" + anchor;
  const [plan, setPlan] = useState<FlopBatch | undefined>(() => {
    try {
      return parseFlopBatch(localStorage.getItem(storageKey) ?? "", anchor);
    } catch {
      return undefined;
    }
  });
  const planRef = useRef(plan);
  const [budget, setBudget] = useState<FlopJobBudget>(plan?.budget ?? 20);
  const [working, setWorking] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const live = useRef(true),
    busy = useRef(false),
    stopping = useRef(false);
  const budgetId = useId();
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      stopping.current = true;
      onBusy(false);
    };
  }, [onBusy]);
  const persist = (next: FlopBatch) => {
    planRef.current = next;
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {}
    if (live.current) setPlan(next);
  };
  const update = (i: number, row: BatchBoard) => {
    const p = planRef.current!;
    const boards = p.boards.map((b, j) => (i === j ? row : b));
    persist({ ...p, boards });
    return row;
  };
  const active = () => live.current && !stopping.current;
  function begin() {
    if (busy.current || disabled) return false;
    busy.current = true;
    stopping.current = false;
    setError("");
    setMessage("");
    setWorking(true);
    onBusy(true);
    return true;
  }
  function end() {
    busy.current = false;
    if (live.current) {
      setWorking(false);
      onBusy(false);
    }
  }
  async function preflight() {
    if (
      !candidates?.length ||
      planRef.current?.boards.some(
        (r) => r.status === "running" || r.status === "sending",
      ) ||
      !begin()
    )
      return;
    try {
      const boards: BatchBoard[] = candidates.map((row) => ({
        board: row.board,
        coverage: row.coverage,
        status: row.hasSaved
          ? "saved"
          : row.coverage === 0
            ? "blocked"
            : "failed-preflight",
      }));
      const mother = await loadFlopMother(call, solution, active);
      for (const row of boards) {
        if (!active()) return;
        if (row.status !== "failed-preflight") continue;
        try {
          const prepared = await prepareFlopJob(
            call,
            mother,
            row.board,
            budget,
            active,
          );
          row.spec = prepared.spec.ref;
          row.bytes = prepared.bytes;
          row.status = "ready";
        } catch (cause) {
          row.message = cause instanceof Error ? cause.message : String(cause);
        }
      }
      if (!active()) return;
      persist({ version: 1, anchor, budget, boards });
      setMessage("已完成各牌面预检；尚未提交求解作业。");
    } catch (cause) {
      if (live.current) setError(String(cause));
    } finally {
      end();
    }
  }
  async function lookup(row: BatchBoard) {
    if (!row.spec) return;
    if (row.job)
      return call<RealJob>("real_analysis_get", { jobId: row.job.id });
    const value = await call<{ jobs: RealJob[] }>("real_workspace_get", {
      jobSpecId: row.spec.id,
    });
    return value.jobs.find(
      (job) =>
        job.spec.id === row.spec!.id &&
        job.spec.contentHash === row.spec!.contentHash,
    );
  }
  async function reconcile() {
    if (!begin()) return;
    try {
      const p = planRef.current;
      if (!p) return;
      for (const [i, row] of p.boards.entries()) {
        if (!active()) return;
        if (row.status !== "sending" && row.status !== "running") continue;
        const job = await lookup(row);
        if (job) update(i, applyFlopJob(row, job));
      }
      if (live.current) setMessage("已核对后台状态；未提交新作业。");
    } catch (cause) {
      if (live.current) setError(String(cause));
    } finally {
      end();
    }
  }
  async function run() {
    if (!planRef.current || !begin()) return;
    try {
      while (active()) {
        const p = planRef.current!,
          i = nextFlopBoard(p.boards);
        if (i < 0) {
          setMessage("本批可提交的牌面已经处理。");
          break;
        }
        let row = p.boards[i];
        if (!row.spec) throw Error("该牌面没有完成独立预检");
        let job = await lookup(row);
        if (!active()) break;
        if (!job) {
          row = update(i, { ...row, status: "sending", message: undefined });
          job = await call<RealJob>("real_analysis_start", {
            specId: row.spec!.id,
            reuseExisting: true,
          });
        }
        row = update(i, applyFlopJob(row, job));
        const deadline = Date.now() + (p.budget + 35) * 1000;
        while (live.current && !stopping.current && row.status === "running") {
          if (Date.now() > deadline) {
            setMessage("当前作业仍未结束；未提交下一面。请先核对后台。");
            return;
          }
          await delay();
          if (!active()) break;
          job = await lookup(row);
          if (!active()) break;
          if (!job) throw Error("未能读取已启动作业，未提交下一面");
          row = update(i, applyFlopJob(row, job));
        }
        if (row.status === "cancelled" || row.status === "failed") {
          stopping.current = true;
          setMessage("批量已暂停；后续牌面没有启动。");
        }
      }
    } catch (cause) {
      if (live.current) setError(String(cause));
    } finally {
      end();
    }
  }
  async function cancelCurrent() {
    if (cancelling) return;
    const p = planRef.current;
    if (!p) return;
    const index = p.boards.findIndex(
      (row) => row.status === "sending" || row.status === "running",
    );
    if (index < 0) return;
    stopping.current = true;
    setCancelling(true);
    setError("");
    try {
      const row = p.boards[index],
        checked = await lookup(row);
      if (!checked) throw Error("提交状态还未确认；已停止后续，请先核对后台。");
      const current = applyFlopJob(row, checked);
      if (current.status === "running") {
        const stopped = await call<RealJob>("real_analysis_cancel", {
          jobId: checked.ref.id,
        });
        if (live.current) {
          update(index, applyFlopJob(current, stopped));
          setMessage("已请求取消当前作业；后续牌面不会启动。");
        }
      } else if (live.current) {
        update(index, current);
        setMessage("该作业已经结束；后续牌面没有启动。");
      }
    } catch (cause) {
      if (live.current) setError(String(cause));
    } finally {
      if (live.current) setCancelling(false);
    }
  }
  const pending = plan?.boards.some(
    (row) => row.status === "sending" || row.status === "running",
  );
  const eligible = plan?.boards.filter((row) => !!row.spec).length ?? 0;
  const results =
    plan?.boards.flatMap((row) =>
      row.status === "completed" && row.result ? [row.result.id] : [],
    ) ?? [];
  return (
    <section aria-label="翻牌串行补算" className="hu-flop-batch-runner">
      <div className="hu-report-options">
        <label htmlFor={budgetId}>单面求解上限</label>
        <select
          id={budgetId}
          disabled={!candidates?.length || working || disabled || !!pending}
          value={budget}
          onChange={(e) => setBudget(e.target.value === "20" ? 20 : 60)}
        >
          <option value={20}>20 秒</option>
          <option value={60}>60 秒</option>
        </select>
        <button
          type="button"
          disabled={
            !candidates?.some((row) => row.coverage > 0 && !row.hasSaved) ||
            working ||
            disabled ||
            !!pending
          }
          onClick={() => void preflight()}
        >
          预检串行补算
        </button>
      </div>
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
      {plan && (
        <>
          <p>
            {eligible} 个通过预检；求解上限合计 {eligible * plan.budget}{" "}
            秒，不含排队和预检。各面串行；刷新不会启动新作业。
          </p>
          <table aria-label="串行补算进度">
            <thead>
              <tr>
                <th>翻牌</th>
                <th>状态</th>
                <th>估算内存</th>
              </tr>
            </thead>
            <tbody>
              {plan.boards.map((row) => (
                <tr key={flopBoardKey(row.board)}>
                  <td>
                    <Board cards={row.board} small />
                  </td>
                  <td title={row.message}>
                    {statusNames[row.status]}
                    {row.message && "：" + row.message}
                  </td>
                  <td>
                    {row.bytes !== undefined
                      ? (row.bytes / 1048576).toFixed(1) + " MiB"
                      : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="hu-report-options">
            <button
              type="button"
              disabled={
                working ||
                disabled ||
                cancelling ||
                nextFlopBoard(plan.boards) < 0
              }
              onClick={() => void run()}
            >
              开始或继续串行补算
            </button>
            <button
              type="button"
              disabled={working || disabled || cancelling || !pending}
              onClick={() => void reconcile()}
            >
              仅核对已提交牌面
            </button>
            {working && (
              <button
                type="button"
                onClick={() => {
                  stopping.current = true;
                  setMessage("已停止后续提交；已启动作业不会自动取消。");
                }}
              >
                停止后续提交
              </button>
            )}
            {pending && (
              <button
                type="button"
                disabled={disabled || cancelling}
                onClick={() => void cancelCurrent()}
              >
                取消当前批量作业
              </button>
            )}
            {results.length > 0 && (
              <button
                type="button"
                disabled={working || disabled}
                onClick={() => void onResults(results)}
              >
                载入本批固定解
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
