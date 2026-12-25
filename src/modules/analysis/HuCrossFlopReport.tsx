import { formatStrategyProbability } from "./probability-display";
import { formatProbability } from "./probability-display";
import {
  loadFlopMother,
  prepareFlopJob,
  type FlopJobBudget,
} from "./flop-report-prepare";
import { HuFlopBatchPreview } from "./HuFlopBatchPreview";
import {
  flopMetric,
  flopEquityValue,
  flopEqr,
  flopEqrOverall,
} from "./flop-report-metrics";
import {
  selectFlopPreset,
  type FlopSelectionPreset,
} from "./flop-report-presets";
import type { TurnPath } from "../../../contracts/solver/turn";
import { readFlopActionTrace, resolveFlopTrace } from "./flop-report-line";
import { useEffect, useRef, useState } from "react";
import { Board } from "../../shared/ui";
import type { Ref } from "./domain";
import type { RealJob, RealSolution, RealSpec, RealTool } from "./real-domain";
import { readRangeComparison } from "./range-comparison-client";
import { actionComposition, rangeResultRows } from "./workbench-data";
import { summarizeRange } from "./range-distribution";
import { actionPaint, actionDisplayOrder } from "./action-colors";
import { actionLabel } from "./action-label";
import type { ActionSizeContext } from "./action-label";

type PendingFlop = {
  schema: 1;
  jobId: string;
  specId: string;
  specHash: string;
  board: string[];
  maxSeconds: number;
  selectedIds?: string[];
};
const pendingPrefix = "riverline:cross-flop-job:";
function readPending(key: string): PendingFlop | undefined {
  try {
    const value = JSON.parse(
      localStorage.getItem(key) ?? "null",
    ) as Partial<PendingFlop> | null;
    if (
      value?.schema === 1 &&
      typeof value.jobId === "string" &&
      /^real-job-[0-9a-f-]{36}$/i.test(value.jobId) &&
      typeof value.specId === "string" &&
      /^real-spec-[0-9a-f-]{36}$/i.test(value.specId) &&
      typeof value.specHash === "string" &&
      /^[0-9a-f]{64}$/i.test(value.specHash) &&
      Array.isArray(value.board) &&
      value.board.length === 3 &&
      new Set(value.board).size === 3 &&
      value.board.every((card) => /^[2-9TJQKA][cdhs]$/.test(card)) &&
      (value.selectedIds === undefined ||
        (Array.isArray(value.selectedIds) &&
          value.selectedIds.length <= 4 &&
          value.selectedIds.every(
            (id) =>
              typeof id === "string" &&
              /^real-solution-[0-9a-f-]{36}$/i.test(id),
          ))) &&
      (value.maxSeconds === 20 || value.maxSeconds === 60)
    )
      return value as PendingFlop;
  } catch {
    // Some private browsing policies disable local storage.
  }
}
function savePending(key: string, value?: PendingFlop) {
  try {
    if (value) localStorage.setItem(key, JSON.stringify(value));
    else localStorage.removeItem(key);
  } catch {}
}
type Source = {
  solution: Pick<Ref, "id" | "contentHash">;
  rounds?: number;
  board: string[];
  coverage: number;
  quality?: RealSolution["quality"];
  caseId?: string;
  jobId?: string;
  exploitabilityBb?: number;
};
type Catalog = {
  anchor: Pick<Ref, "id" | "contentHash">;
  sources: Source[];
  scanLimit: number;
  candidate?: { board: string[]; coverage: number; hasSaved: boolean };
};
type Row = Source & {
  frequencies: (number | null)[];
  ev: number | null;
  eq: number | null;
  potBb: number;
  reach?: number;
};
type Report = {
  rows: Row[];
  actions: string[];
  sizeContext?: ActionSizeContext;
  actor: 0 | 1;
  line?: string;
};
const pct = (n: number | null, digits = 1) => formatProbability(n,{digits,allowAboveOne:true});
const bb = (n: number | null) => (n === null ? "—" : n.toFixed(2) + " bb");
const boardKey = (cards: string[]) => [...cards].sort().join("");
const rowEqr = (row: Row) => flopEqr(row.ev, flopEquityValue(row));
const maxBoards = 4;
const texture = (board: string[]) => {
  const ranks = new Set(board.map((card) => card[0])).size;
  const suits = new Set(board.map((card) => card[1])).size;
  return {
    ranks: ranks === 1 ? "三条牌面" : ranks === 2 ? "对子牌面" : "无对子",
    suits: suits === 1 ? "单色" : suits === 2 ? "双色" : "彩虹",
  };
};

export type ResidentComparison = {
  anchor: Catalog["anchor"];
  sources: () => Promise<Catalog>;
  compare: (
    keys: Source[],
    line: boolean,
    cancelled: () => boolean,
  ) => Promise<Report>;
  supplement: (refresh: () => void) => React.ReactNode;
};
export function HuCrossFlopReport({
  resident,
  solution,
  evScale,
  currentFlopPath,
  currentBoard,
  call = async () => {
    throw Error("此数据源不支持 CPU 作业");
  },
}: {
  solution?: RealSolution;
  resident?: ResidentComparison;
  evScale: number;
  currentFlopPath: TurnPath;
  currentBoard: string[];
  call?: <T>(
    tool: RealTool | "artifact_inspect" | "range_get",
    input?: Record<string, unknown>,
  ) => Promise<T>;
}) {
  const [catalog, setCatalog] = useState<Catalog>();
  const [selected, setSelected] = useState<string[]>([]);
  const [report, setReport] = useState<Report>();
  const [scope, setScope] = useState<"root" | "line">("root");
  const [view, setView] = useState<"chart" | "table" | "groups">("table");
  const [metric, setMetric] = useState<"strategy" | "ev" | "eq" | "eqr">(
    "strategy",
  );
  const [busy, setBusy] = useState(false);
  const [batchBusy, setBatchBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [paired, setPaired] = useState("all");
  const [suitTexture, setSuitTexture] = useState("all");
  const [activeGroup, setActiveGroup] = useState<string>();
  const [sort, setSort] = useState<{
    key: "board" | "ev" | "eq" | "eqr" | number;
    descending: boolean;
  }>({ key: "board", descending: false });
  const sortBy = (key: typeof sort.key) =>
    setSort((prev) => ({
      key,
      descending: prev.key === key ? !prev.descending : key !== "board",
    }));
  const direction = (key: typeof sort.key) =>
    sort.key !== key ? "none" : sort.descending ? "descending" : "ascending";
  const [boardText, setBoardText] = useState("");
  const singleForm = useRef<HTMLDetailsElement>(null);
  const [budget, setBudget] = useState<FlopJobBudget>(60);
  const [prepared, setPrepared] = useState<{
    spec: RealSpec;
    board: string[];
    bytes: number;
    coverage: number;
    maxSeconds: number;
  }>();
  const ticket = useRef(0);
  const anchor = resident?.anchor ?? solution!.ref;
  const jobKey = pendingPrefix + anchor.contentHash;
  const [pending, setPending] = useState<PendingFlop>();
  const [jobStatus, setJobStatus] = useState<RealJob["status"]>();
  const [cancelling, setCancelling] = useState(false);
  useEffect(() => {
    const cached = readPending(jobKey);
    if (cached && !resident) resumeJob(cached);
    return () => {
      ++ticket.current;
    };
  }, [jobKey]);

  async function discover() {
    const id = ++ticket.current;
    setBusy(true);
    setProgress("核对固定输入与已有翻牌解…");
    setErrors([]);
    setReport(undefined);
    try {
      const value = resident
        ? await resident.sources()
        : await call<Catalog>("real_flop_report_sources", {
            solutionId: anchor.id,
          });
      if (id !== ticket.current) return;
      if (value.anchor.contentHash !== anchor.contentHash)
        throw Error("固定解校验不匹配");
      setCatalog(value);
      setSelected(value.sources.slice(0, 2).map((item) => item.solution.id));
      setProgress("找到 " + value.sources.length + " 个牌面有可信固定解。");
    } catch (error) {
      if (id === ticket.current) {
        setErrors([String(error)]);
        setProgress("");
      }
    } finally {
      if (id === ticket.current) setBusy(false);
    }
  }

  async function prepareBoard() {
    if (!catalog || busy || batchBusy || pending) return;
    const board = boardText
      .trim()
      .split(/[ ,]+/)
      .map((card) => card[0]?.toUpperCase() + card[1]?.toLowerCase());
    if (
      !/^[2-9TJQKA][cdhs](?:[ ,]+[2-9TJQKA][cdhs]){2}$/i.test(
        boardText.trim(),
      ) ||
      board.length !== 3 ||
      new Set(board).size !== 3
    ) {
      setErrors(["请输入三张不同的公牌，例如 As 4d 8h。"]);
      return;
    }
    if (
      catalog.sources.some(
        (source) => boardKey(source.board) === boardKey(board),
      )
    ) {
      setErrors(["这个牌面已经有同输入的固定解，请直接从列表选择。"]);
      return;
    }
    const requested = ++ticket.current;
    setBusy(true);
    setErrors([]);
    setPrepared(undefined);
    setProgress("正在复制固定输入并预估新牌面的资源…");
    try {
      const precheck = await call<Catalog>("real_flop_report_sources", {
        solutionId: anchor.id,
        candidateBoard: board,
      });
      if (requested !== ticket.current) return;
      if (
        precheck.anchor.contentHash !== anchor.contentHash ||
        !precheck.candidate ||
        boardKey(board) !== boardKey(precheck.candidate.board) ||
        !Number.isFinite(precheck.candidate.coverage) ||
        precheck.candidate.coverage < 0 ||
        precheck.candidate.coverage > 1
      )
        throw Error("本次牌面先验与母范围不匹配，未提交作业");
      if (precheck.candidate.hasSaved) {
        const found = precheck.sources.find(
          (source) => boardKey(source.board) === boardKey(board),
        );
        if (!found) throw Error("已有固定解未能通过目录读取校验。");
        setCatalog((last) => {
          const byBoard = new Map(
            (last?.sources ?? []).map((source) => [
              boardKey(source.board),
              source,
            ]),
          );
          for (const source of precheck.sources) {
            const key = boardKey(source.board);
            if (key === boardKey(board) || !byBoard.has(key))
              byBoard.set(key, source);
          }
          return { ...precheck, sources: [...byBoard.values()] };
        });
        setSelected((last) => {
          const replaced = catalog.sources.find(
            (source) => boardKey(source.board) === boardKey(board),
          );
          const kept = last.filter(
            (source) =>
              source !== replaced?.solution.id && source !== found.solution.id,
          );
          return kept.length < maxBoards ? [...kept, found.solution.id] : kept;
        });
        setReport(undefined);
        setProgress("找到已有同输入固定解，已加入可用牌面；无需重算。");
        return;
      }
      if (precheck.candidate.coverage === 0)
        throw Error("这张翻牌阻断了全部兼容范围，未创建局面或作业。");
      const active = () => requested === ticket.current;
      const mother = await loadFlopMother(call, solution!, active);
      const { spec, bytes } = await prepareFlopJob(
        call,
        mother,
        board,
        budget,
        active,
      );
      if (!active()) return;
      setPrepared({
        spec,
        board,
        bytes,
        coverage: precheck.candidate.coverage,
        maxSeconds: budget,
      });
      setProgress("预检通过。按下「计算新牌面」前不会启动计算。");
    } catch (error) {
      if (requested === ticket.current) {
        setErrors([String(error)]);
        setProgress("");
      }
    } finally {
      if (requested === ticket.current) setBusy(false);
    }
  }

  async function readOwnJob(handle: PendingFlop) {
    const job = await call<RealJob>("real_analysis_get", {
      jobId: handle.jobId,
    });
    if (
      job.ref.id !== handle.jobId ||
      job.spec.id !== handle.specId ||
      job.spec.contentHash !== handle.specHash
    )
      throw Error("历史作业与本页预检规格不一致；未取消或重新提交任何作业");
    return job;
  }

  async function watchJob(handle: PendingFlop, current: number) {
    const { board, maxSeconds } = handle;
    try {
      const maxPolls = Math.ceil((maxSeconds + 45) / 0.8);
      for (let i = 0; i < maxPolls; i++) {
        if (current !== ticket.current) return;
        const job = await readOwnJob(handle);
        if (current !== ticket.current) return;
        setJobStatus(job.status);
        if (job.status === "completed" && job.result) {
          const value = await call<Catalog>("real_flop_report_sources", {
            solutionId: anchor.id,
          });
          if (current !== ticket.current) return;
          savePending(jobKey);
          setPending(undefined);
          if (
            value.anchor.contentHash !== anchor.contentHash ||
            !value.sources.some(
              (row) =>
                row.solution.id === job.result!.id &&
                boardKey(row.board) === boardKey(board),
            )
          )
            throw Error("新解已保存，但未通过同输入报告校验");
          setCatalog(value);
          setSelected((last) => {
            const known = new Set(
              value.sources.map((source) => source.solution.id),
            );
            const old = last.length
              ? last
              : (handle.selectedIds ?? [anchor.id]);
            return [
              ...new Set([
                ...old
                  .filter((sourceId) => known.has(sourceId))
                  .slice(0, maxBoards - 1),
                job.result!.id,
              ]),
            ];
          });
          setBoardText("");
          setReport(undefined);
          setProgress(
            `已保存 ${board.join(" ")} 的固定解；点「读取已选牌面」更新报告。`,
          );
          return;
        }
        if (["cancelled", "failed", "interrupted"].includes(job.status)) {
          savePending(jobKey);
          setPending(undefined);
          if (job.status === "cancelled") {
            setProgress("已取消本次补算；没有删除任何已解翻牌。");
            return;
          }
          throw Error(job.error || job.status);
        }
        const label =
          job.status === "queued"
            ? "排队"
            : job.status === "cancel_requested"
              ? "正在取消"
              : "计算中";
        setProgress(
          `新牌面 ${board.join(" ")} · ${label} · ${job.iterations} 次迭代`,
        );
        await new Promise((resolve) => setTimeout(resolve, 800));
      }
      setProgress("后台作业仍可续查或取消；未自动重复提交。");
    } catch (error) {
      if (current === ticket.current) {
        setErrors([String(error)]);
        setProgress("");
      }
    } finally {
      if (current === ticket.current) setBusy(false);
    }
  }

  function resumeJob(handle: PendingFlop) {
    const current = ++ticket.current;
    setPending(handle);
    setBusy(true);
    setErrors([]);
    setProgress("续查已提交的翻牌作业，不重复提交…");
    void watchJob(handle, current);
  }

  async function cancelJob() {
    if (!pending || cancelling) return;
    setCancelling(true);
    const current = ticket.current;
    try {
      const job = await readOwnJob(pending);
      if (current !== ticket.current) return;
      if (
        job.status === "queued" ||
        job.status === "running" ||
        job.status === "postprocessing"
      ) {
        await call("real_analysis_cancel", { jobId: job.ref.id });
        if (current !== ticket.current) return;
        setJobStatus("cancel_requested");
        setProgress("已请求取消，正在核对后台状态…");
      }
      if (!busy) resumeJob(pending);
    } catch (error) {
      if (current === ticket.current) setErrors([String(error)]);
    } finally {
      setCancelling(false);
    }
  }

  async function solveBoard() {
    if (busy || batchBusy || pending || !prepared) return;
    const current = ++ticket.current;
    const { spec, board, maxSeconds } = prepared;
    setBusy(true);
    setErrors([]);
    setProgress("正在排队当前翻牌…");
    setPrepared(undefined);
    try {
      const started = await call<RealJob>("real_analysis_start", {
        specId: spec.ref.id,
      });
      if (
        started.spec.id !== spec.ref.id ||
        started.spec.contentHash !== spec.ref.contentHash
      )
        throw Error("后台返回了不相符的补算规格");
      const handle: PendingFlop = {
        schema: 1,
        jobId: started.ref.id,
        specId: spec.ref.id,
        specHash: spec.ref.contentHash,
        board,
        maxSeconds,
        selectedIds: selected,
      };
      savePending(jobKey, handle);
      if (current !== ticket.current) return;
      setPending(handle);
      setJobStatus(started.status);
      await watchJob(handle, current);
    } catch (error) {
      if (current === ticket.current) {
        setErrors([String(error)]);
        setProgress("");
        setBusy(false);
      }
    }
  }
  async function acceptBatchResults(ids: string[]) {
    if (busy || batchBusy) return;
    const current = ++ticket.current;
    setBusy(true);
    setErrors([]);
    try {
      const updated = await call<Catalog>("real_flop_report_sources", {
        solutionId: anchor.id,
      });
      if (current !== ticket.current) return;
      const valid = updated.sources.filter((source) =>
        ids.includes(source.solution.id),
      );
      if (updated.anchor.contentHash !== anchor.contentHash || !valid.length)
        throw Error("未能从同输入目录核验本批固定解");
      setCatalog(updated);
      setSelected(valid.map((source) => source.solution.id));
      setReport(undefined);
      setProgress(
        "已选中本批 " + valid.length + " 个可比较固定解；可读取已选牌面。",
      );
    } catch (cause) {
      if (current === ticket.current) setErrors([String(cause)]);
    } finally {
      if (current === ticket.current) setBusy(false);
    }
  }

  function choosePreset(preset: FlopSelectionPreset) {
    if (!catalog || busy) return;
    setSelected(
      selectFlopPreset(catalog.sources, preset, maxBoards, currentBoard),
    );
    setReport(undefined);
    setErrors([]);
    setProgress("只更新已选牌面；尚未提交求解或读取报告。");
  }

  async function compare() {
    if (
      batchBusy ||
      !catalog ||
      !selected.length ||
      selected.length > maxBoards
    )
      return;
    const id = ++ticket.current;
    const keys = catalog.sources.filter((item) =>
      selected.includes(item.solution.id),
    );
    setReport(undefined);
    setBusy(true);
    setErrors([]);
    const out: Row[] = [],
      failed: string[] = [],
      zeroReach: string[] = [];
    const cancelled = () => id !== ticket.current;
    let actor: 0 | 1 | null = null;
    let actions: string[] = [],
      sizeContext: ActionSizeContext | undefined;
    try {
      if (resident) {
        const result = await resident.compare(
          keys,
          scope === "line",
          cancelled,
        );
        if (!cancelled()) {
          setReport(result);
          setProgress(`已核验 ${result.rows.length} / ${keys.length} 个牌面`);
        }
        return;
      }
      if (!solution) return;
      const trace =
        scope === "line" && currentFlopPath.length
          ? await readFlopActionTrace(
              call,
              solution,
              currentBoard,
              currentFlopPath,
              cancelled,
            )
          : [];
      for (const source of keys) {
        if (id !== ticket.current) return;
        setProgress(
          `正在核验第 ${out.length + failed.length + zeroReach.length + 1} / ${keys.length} 个固定解…`,
        );
        try {
          const fixed =
            source.solution.id === anchor.id
              ? solution
              : await call<RealSolution>("real_solution_load", {
                  solutionId: source.solution.id,
                });
          if (fixed.ref.contentHash !== source.solution.contentHash)
            throw Error("固定解已变更");
          const line = trace.length
            ? await resolveFlopTrace(
                call,
                fixed,
                source.board,
                source.coverage,
                trace,
                cancelled,
              )
            : undefined;
          if (line?.reach === 0) {
            zeroReach.push(source.board.join(" "));
            continue;
          }
          const data = await readRangeComparison({
            solutionId: fixed.ref.id,
            fixedSolution: fixed,
            path: [],
            turnPath: line?.path ?? [],
            evScale,
            cancelled: () => ticket.current !== id,
          });
          if (id !== ticket.current) return;
          if (
            data.actor === null ||
            boardKey(data.board) !== boardKey(source.board) ||
            (actor !== null &&
              (actor !== data.actor ||
                JSON.stringify(actions) !== JSON.stringify(data.actions) ||
                sizeContext?.potBb !== data.sizeContext.potBb ||
                JSON.stringify(sizeContext?.investedBb) !==
                  JSON.stringify(data.sizeContext.investedBb)))
          )
            throw Error("行动方、牌面或行动菜单与本报告不一致");
          actor ??= data.actor;
          actions = data.actions;
          sizeContext = data.sizeContext;
          const rows = rangeResultRows(data.series[data.actor].rows);
          const hasWeights = rows.every(
            (row) =>
              row.conditionalProbability !== null &&
              Number.isFinite(row.conditionalProbability) &&
              row.conditionalProbability >= 0,
          );
          const summary = hasWeights ? summarizeRange(rows) : undefined;
          const frequencies = actions.map((_, index) => {
            const part = actionComposition(rows, [index]);
            return part.totalMass && part.selectedMass !== null
              ? part.selectedMass / part.totalMass
              : null;
          });
          out.push({
            ...source,
            coverage: line?.coverage ?? source.coverage,
            reach: line?.reach,
            potBb: data.sizeContext.potBb * evScale,
            ev: summary?.meanEvBb ?? null,
            eq: summary?.meanEquity ?? null,
            frequencies,
          });
        } catch (error) {
          failed.push(source.board.join(" ") + "：" + String(error));
        }
      }
      if (id === ticket.current) {
        if (actor !== null)
          setReport({
            rows: out,
            actions,
            actor,
            sizeContext,
            line: trace.length
              ? trace
                  .map(
                    ({ actor, action, potBb, investedBb }) =>
                      (actor === 0 ? "OOP " : "IP ") +
                      actionLabel(action, { actor, potBb, investedBb }),
                  )
                  .join(" → ")
              : undefined,
          });
        setErrors(failed);
        setProgress(
          "已核验 " +
            out.length +
            " / " +
            keys.length +
            " 个已选牌面。" +
            (zeroReach.length
              ? " 此线零到达，不参与均值：" + zeroReach.join("；")
              : ""),
        );
      }
    } catch (error) {
      if (!cancelled()) {
        setErrors([String(error)]);
        setProgress("未生成报告。");
      }
    } finally {
      if (id === ticket.current) setBusy(false);
    }
  }
  const rows =
    report?.rows
      .filter((row) => {
        const t = texture(row.board);
        return (
          (paired === "all" ||
            (t.ranks !== "无对子") === (paired === "paired")) &&
          (suitTexture === "all" || t.suits === suitTexture)
        );
      })
      .sort((a, b) => {
        if (sort.key === "board")
          return (
            boardKey(a.board).localeCompare(boardKey(b.board)) *
            (sort.descending ? -1 : 1)
          );
        const read = (row: Row) =>
          typeof sort.key === "number"
            ? row.frequencies[sort.key]
            : sort.key === "eqr"
              ? rowEqr(row)
              : sort.key === "eq"
                ? row.eq
                : row.ev;
        const left = read(a),
          right = read(b);
        return left === null
          ? right === null
            ? 0
            : 1
          : right === null
            ? -1
            : (left - right) * (sort.descending ? -1 : 1);
      }) ?? [];
  const coverage = rows.reduce((sum, row) => sum + row.coverage, 0);
  const average = (samples: Row[], read: (row: Row) => number | null) =>
    flopMetric(samples, read).average;
  const weighted = (metric: (row: Row) => number | null) =>
    average(rows, metric);
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const t = texture(row.board);
    const name = t.ranks + " · " + t.suits;
    const bucket = groups.get(name) ?? [];
    bucket.push(row);
    groups.set(name, bucket);
  }
  const scalarValue = (row: Row) =>
    metric === "ev" ? row.ev : metric === "eqr" ? rowEqr(row) : row.eq;
  const exposure = flopMetric(
    rows,
    metric === "strategy"
      ? (row) =>
          row.frequencies.every(
            (value) => value !== null && Number.isFinite(value),
          )
            ? 1
            : null
      : scalarValue,
  );
  const metricName = {
    strategy: "策略",
    ev: "EV",
    eq: "权益",
    eqr: "权益实现率",
  }[metric];
  const formatScalar = metric === "ev" ? bb : pct;
  const currentMean =
    metric === "eqr" ? flopEqrOverall(rows) : exposure.average;
  const scalarMin = Math.min(
    0,
    ...rows.flatMap((row) => {
      const v = scalarValue(row);
      return v === null ? [] : [v];
    }),
  );
  const scalarMax = Math.max(
    metric === "ev" ? 0 : 1,
    ...rows.flatMap((row) => {
      const v = scalarValue(row);
      return v === null ? [] : [v];
    }),
  );
  function stack(row: Pick<Row, "frequencies">) {
    const list = actionDisplayOrder(report!.actions).map(({ index }) => ({
      action: report!.actions[index],
      value: row.frequencies[index],
    }));
    if (!list.length || list.some((item) => item.value === null))
      return <span>部分策略未知</span>;
    const label = list
      .map(
        ({ action, value }) =>
          actionLabel(action, report!.sizeContext) + " " + formatStrategyProbability(value,{digits:1}),
      )
      .join(" / ");
    return (
      <div
        className="hu-cross-flop-stack"
        role="img"
        aria-label={label}
        title={label}
      >
        {list.map(({ action, value }) => (
          <i
            key={action}
            style={{
              flexGrow: value!,
              background: actionPaint(action, report!.actions),
            }}
          />
        ))}
      </div>
    );
  }
  return (
    <section className="hu-cross-flop" aria-label="跨翻牌聚合报告">
      <h3 title="相同范围、下注树和引擎的固定解">跨翻牌聚合报告</h3>
      <div className="hu-report-options">
        <button type="button" disabled={busy} onClick={() => void discover()}>
          {catalog ? "重新查找同输入的已解翻牌" : "查找同输入的已解翻牌"}
        </button>
        {currentFlopPath.length > 0 && (
          <label>
            比较位置{" "}
            <select
              aria-label="跨翻牌比较位置"
              value={scope}
              disabled={busy}
              onChange={(event) => {
                setScope(event.target.value === "line" ? "line" : "root");
                setReport(undefined);
                setErrors([]);
                setProgress("");
              }}
            >
              <option value="root">翻牌起点</option>
              <option value="line">当前公共行动线</option>
            </select>
          </label>
        )}
        {catalog && (
          <button
            type="button"
            disabled={busy || batchBusy || !selected.length}
            onClick={() => void compare()}
          >
            读取已选牌面（{selected.length}）
          </button>
        )}
      </div>
      {progress && <p role="status">{progress}</p>}
      {pending && (
        <div className="hu-report-options" aria-label="翻牌补算控制">
          {!busy && (
            <>
              <button type="button" onClick={() => resumeJob(pending)}>
                续查本次补算
              </button>
              <button
                type="button"
                disabled={cancelling}
                onClick={() => {
                  savePending(jobKey);
                  setPending(undefined);
                  setJobStatus(undefined);
                  setErrors([]);
                  setProgress("已清除续查标记；后台作业未被取消。");
                }}
              >
                仅清除续查标记
              </button>
            </>
          )}
          <button
            type="button"
            disabled={cancelling || jobStatus === "cancel_requested"}
            onClick={() => void cancelJob()}
          >
            取消本次补算
          </button>
        </div>
      )}

      {catalog && resident?.supplement(() => void discover())}
      {catalog && solution && (
        <details ref={singleForm}>
          <summary>补算一个新牌面</summary>
          <div className="hu-report-options">
            <label>
              翻牌{" "}
              <input
                aria-label="新翻牌牌码"
                placeholder="As 4d 8h"
                value={boardText}
                disabled={busy}
                onChange={(event) => {
                  setBoardText(event.target.value);
                  setPrepared(undefined);
                }}
              />
            </label>
            <label>
              预算{" "}
              <select
                aria-label="新翻牌求解预算"
                value={budget}
                disabled={busy}
                onChange={(event) => {
                  setBudget(event.target.value === "20" ? 20 : 60);
                  setPrepared(undefined);
                }}
              >
                <option value={20}>20 秒 · 100 次</option>
                <option value={60}>60 秒 · 500 次</option>
              </select>
            </label>
            <button
              type="button"
              disabled={busy || batchBusy || !!pending}
              onClick={() => void prepareBoard()}
            >
              预检新牌面
            </button>
          </div>
          {prepared && (
            <div className="hu-report-options">
              <span>
                内存估计 {(prepared.bytes / 1048576).toFixed(1)} MiB · 最多{" "}
                {prepared.maxSeconds} 秒 · 翻牌先验覆盖{" "}
                {pct(prepared.coverage, 4)}
              </span>
              <button
                type="button"
                disabled={busy || batchBusy}
                onClick={() => void solveBoard()}
              >
                计算新牌面
              </button>
            </div>
          )}
        </details>
      )}

      {catalog && solution && (
        <HuFlopBatchPreview
          solution={solution}
          call={call}
          disabled={busy || !!pending}
          onBatchBusy={setBatchBusy}
          onBatchResults={(ids) => void acceptBatchResults(ids)}
          onOpenSingle={(board) => {
            setBoardText(board.join(" "));
            setPrepared(undefined);
            if (singleForm.current) singleForm.current.open = true;
          }}
        />
      )}
      {!!errors.length && (
        <ul role="alert">
          {errors.map((error) => (
            <li key={error}>{error}</li>
          ))}
        </ul>
      )}
      {catalog && (
        <details open={!report}>
          <summary>
            可用牌面（{catalog.sources.length}）· 每次最多 {maxBoards} 个
          </summary>
          <div
            className="hu-report-options"
            role="group"
            aria-label="已解牌面选择预设"
          >
            <button
              type="button"
              disabled={busy}
              onClick={() => choosePreset("coverage")}
            >
              优先覆盖
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => choosePreset("texture")}
            >
              分散纹理
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => choosePreset("similar")}
            >
              接近当前牌面
            </button>
          </div>
          <p>
            已选 {selected.length} 面；翻牌先验覆盖{" "}
            {pct(
              catalog.sources
                .filter((source) => selected.includes(source.solution.id))
                .reduce((sum, source) => sum + source.coverage, 0),
              4,
            )}
            。如比较当前行动线，读取结果后再按真实到达率加权。
          </p>
          <div className="hu-cross-flop-pick">
            {catalog.sources.map((source) => (
              <label key={source.solution.id}>
                <input
                  type="checkbox"
                  aria-label={"选择翻牌 " + source.board.join(" ")}
                  disabled={
                    busy ||
                    (!selected.includes(source.solution.id) &&
                      selected.length >= maxBoards)
                  }
                  checked={selected.includes(source.solution.id)}
                  onChange={(e) => {
                    setReport(undefined);
                    setSelected(
                      e.target.checked
                        ? [...selected, source.solution.id]
                        : selected.filter((id) => id !== source.solution.id),
                    );
                  }}
                />
                <Board cards={source.board} small />
                <span>
                  {source.rounds !== undefined
                    ? "GPU · " + source.rounds + " 轮"
                    : source.quality === "target-met"
                      ? "达标"
                      : "预算结束"}{" "}
                  · {pct(source.coverage, 4)}
                </span>
              </label>
            ))}
          </div>
          {catalog.sources.length <= 1 && (
            <p>
              当前扫描中没有第二个可比的翻牌。要比较更多牌面，可在这里预检并补算。
            </p>
          )}
        </details>
      )}
      {report && (
        <>
          <div className="hu-report-options">
            <button
              type="button"
              aria-pressed={view === "table"}
              onClick={() => setView("table")}
            >
              表格
            </button>
            <button
              type="button"
              aria-pressed={view === "chart"}
              onClick={() => setView("chart")}
            >
              图形
            </button>
            <button
              type="button"
              aria-pressed={view === "groups"}
              onClick={() => setView("groups")}
            >
              按牌面分组
            </button>
            <label>
              牌型{" "}
              <select
                aria-label="聚合牌型"
                value={paired}
                onChange={(e) => setPaired(e.target.value)}
              >
                <option value="all">全部</option>
                <option value="paired">有对子</option>
                <option value="unpaired">无对子</option>
              </select>
            </label>
            <label>
              花色{" "}
              <select
                aria-label="聚合花色纹理"
                value={suitTexture}
                onChange={(e) => setSuitTexture(e.target.value)}
              >
                <option value="all">全部</option>
                {["单色", "双色", "彩虹"].map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
            </label>
            {view === "chart" && (
              <label>
                指标{" "}
                <select
                  aria-label="聚合图形指标"
                  value={metric}
                  onChange={(e) => setMetric(e.target.value as typeof metric)}
                >
                  <option value="strategy">策略</option>
                  <option value="ev">EV</option>
                  <option value="eq">权益</option>
                  <option value="eqr">权益实现率</option>
                </select>
              </label>
            )}
          </div>
          <p>
            {report.line ? (
              <>
                当前行动线：{report.line}。{rows.length}{" "}
                个实际牌面；翻牌且到达此线的联合概率覆盖{" "}
              </>
            ) : (
              <>
                当前展示 {rows.length}{" "}
                个实际牌面，组合阻断加权的完整翻牌分布覆盖{" "}
              </>
            )}
            {pct(coverage, 4)}。以下平均值仅针对已读的可见样本；—
            表示无可用数据或分母为零。
          </p>
          {rows.length === 0 ? (
            <p className="hu-cross-flop-empty" role="note">
              {report.rows.length > 0
                ? "当前筛选没有匹配的已读牌面。放宽牌型或花色筛选即可恢复报告。"
                : "未读到符合当前行动线的样本，不能计算指标。"}
            </p>
          ) : view === "table" ? (
            <table aria-label="跨翻牌策略表">
              <thead>
                <tr>
                  <th scope="col" aria-sort={direction("board")}>
                    <button type="button" onClick={() => sortBy("board")}>
                      牌面
                    </button>
                  </th>
                  <th scope="col">覆盖</th>
                  {report.line && <th scope="col">线到达率</th>}
                  {report.actions.map((action, index) => (
                    <th scope="col" key={action} aria-sort={direction(index)}>
                      <button type="button" onClick={() => sortBy(index)}>
                        {actionLabel(action, report.sizeContext)}
                      </button>
                    </th>
                  ))}
                  <th scope="col">
                    <button type="button" onClick={() => sortBy("ev")}>
                      EV
                    </button>
                  </th>
                  <th scope="col">
                    <button type="button" onClick={() => sortBy("eq")}>
                      权益
                    </button>
                  </th>
                  <th
                    scope="col"
                    aria-sort={direction("eqr")}
                    title="当前范围 EV ÷（当前底池 × 权益）"
                  >
                    <button type="button" onClick={() => sortBy("eqr")}>
                      EQR
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">已读样本均值</th>
                  <td>{pct(coverage, 4)}</td>
                  {report.line && <td>—</td>}
                  {report.actions.map((action, index) => (
                    <td key={action}>
                      {formatStrategyProbability(weighted((row) => row.frequencies[index]),{digits:1})}
                    </td>
                  ))}
                  <td>{bb(weighted((row) => row.ev))}</td>
                  <td>{formatStrategyProbability(weighted((row) => row.eq),{digits:1})}</td>
                  <td>{formatStrategyProbability(flopEqrOverall(rows),{digits:1,allowAboveOne:true})}</td>
                </tr>
                {rows.map((row) => (
                  <tr key={row.solution.id}>
                    <td>
                      {resident ? (
                        <a
                          href={`/solver/real?new=1#gpu=${row.solution.id}.${row.solution.contentHash}`}
                          target="_blank"
                          rel="noopener"
                        >
                          <Board cards={row.board} small />
                        </a>
                      ) : row.jobId && row.caseId ? (
                        <a
                          aria-label={"打开翻牌 " + row.board.join(" ")}
                          href={
                            "/solver/real?" +
                            new URLSearchParams({
                              case: row.caseId,
                              job: row.jobId,
                            }).toString()
                          }
                          target="_blank"
                          rel="noopener"
                        >
                          <Board cards={row.board} small />
                        </a>
                      ) : (
                        <Board cards={row.board} small />
                      )}
                    </td>
                    <td
                      title={
                        row.rounds !== undefined
                          ? "GPU · " + row.rounds + " 轮"
                          : (row.quality === "target-met"
                              ? "求解达标"
                              : "预算结束") +
                            " · exploitability " +
                            row.exploitabilityBb?.toFixed(4) +
                            " bb"
                      }
                    >
                      {pct(row.coverage, 4)}
                    </td>
                    {report.line && <td>{pct(row.reach ?? null)}</td>}
                    {report.actions.map((action, index) => (
                      <td key={action}>{formatStrategyProbability(row.frequencies[index],{digits:1})}</td>
                    ))}
                    <td>{bb(row.ev)}</td>
                    <td>{formatStrategyProbability(row.eq,{digits:1})}</td>
                    <td>{formatStrategyProbability(rowEqr(row),{digits:1,allowAboveOne:true})}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : view === "groups" ? (
            <section aria-label="跨翻牌牌面分组">
              <p>
                分组的成员是公共牌面，不是手牌组合；占比、EV
                与权益均按当前可见牌面的
                {report.line ? "翻牌先验 × 行动线到达率" : "翻牌先验"}加权。
              </p>
              {[...groups].map(([name, items]) => (
                <div key={name} className="hu-cross-flop-texture">
                  <button
                    type="button"
                    aria-expanded={activeGroup === name}
                    onClick={() =>
                      setActiveGroup(activeGroup === name ? undefined : name)
                    }
                  >
                    {name} · {items.length} 个牌面
                  </button>
                  {stack({
                    frequencies: report.actions.map((_, index) =>
                      average(items, (item) => item.frequencies[index]),
                    ),
                  })}
                  <small>
                    EV {bb(average(items, (item) => item.ev))} · EQ{" "}
                    {formatStrategyProbability(average(items, (item) => item.eq),{digits:1})}
                  </small>
                  {activeGroup === name && (
                    <div className="hu-cross-flop-texture-boards">
                      {items.map((row) => (
                        <span key={row.solution.id}>
                          <Board cards={row.board} small />
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </section>
          ) : (
            <div
              role="group"
              aria-label="跨翻牌策略图形"
              className="hu-cross-flop-chart"
            >
              <small className="hu-cross-flop-metric-note">
                {metricName} · 有值 {exposure.known}/{exposure.total} 面
                {metric !== "strategy" && currentMean !== null
                  ? " · 已读样本 " +
                    (metric === "eqr" ? "综合 " : "均值 ") +
                    formatScalar(currentMean)
                  : null}
                {exposure.known < exposure.total && " · 缺值不当作 0，不合计"}
                {metric === "eqr" && " · 加权 EV ÷ 加权（权益 × 当前底池）"}
              </small>
              {metric === "strategy" && (
                <small>
                  {actionDisplayOrder(report.actions)
                    .map(({ index }) =>
                      actionLabel(report.actions[index], report.sizeContext),
                    )
                    .join(" · ")}
                </small>
              )}
              {rows.map((row) => (
                <div key={row.solution.id}>
                  <Board cards={row.board} small />{" "}
                  {metric === "strategy"
                    ? stack(row)
                    : (() => {
                        const value = scalarValue(row);
                        const label = formatScalar(value);
                        if (value === null)
                          return (
                            <span className="hu-cross-flop-no-value">
                              此牌面无可用数据
                            </span>
                          );
                        const min = scalarMin;
                        const max = scalarMax;
                        const span = max - min || 1;
                        return (
                          <>
                            <div
                              role="img"
                              aria-label={label}
                              className="hu-cross-flop-scalar"
                            >
                              {min < 0 && max > 0 && (
                                <b
                                  className="hu-cross-flop-zero"
                                  style={{ left: (-min / span) * 100 + "%" }}
                                  aria-hidden="true"
                                />
                              )}
                              <i
                                style={{
                                  left:
                                    ((Math.min(0, value) - min) / span) * 100 +
                                    "%",
                                  width: (Math.abs(value) / span) * 100 + "%",
                                }}
                              />
                            </div>
                            <span>{label}</span>
                          </>
                        );
                      })()}
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
