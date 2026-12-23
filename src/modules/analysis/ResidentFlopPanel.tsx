import type { DraftUpdate } from "./StudyTreeEditor";
import type { GpuPlan } from "./gpu-adapter";
import { useEffect, useState } from "react";
import { WorkbenchGuide } from "./WorkbenchGuide";
import { ResidentProgressPanel } from "./ResidentProgress";
import type { ResidentProgress } from "../../../runtime/engines/resident-progress";
import type { ResidentCatalog } from "../../../runtime/engines/resident-flop";
import { url } from "./study-file-info";
import { trial } from "./compact-api";
import { Board } from "../../shared/ui";
import { connectAnalysis } from "./client";
import type { StudyDraft } from "./study-templates";
import {
  dcfrMaxRounds,
  checkpointStride,
} from "../../../contracts/solver/resident-worker-pin";
import s from "./ResidentFlopPanel.module.css";

import {
  gpuRequest,
  residentRequest,
  residentRanges,
  type ResidentKey,
} from "./gpu-adapter";
export function ResidentFlopPanel({
  draft,
  disabled,
  update,
  onOpen,
  onBusy,
  reuse,
}: {
  draft: StudyDraft;
  disabled: boolean;
  update: DraftUpdate;
  onOpen: (key: ResidentKey) => void;
  onBusy: (busy: boolean) => void;
  reuse?: string;
}) {
  const [running, setRunning] = useState<{
    started: number;
    state: ResidentProgress;
  }>();

  const [source, setSource] = useState<ResidentCatalog[number]>(),
    [cap, setCap] = useState("4096"),
    [mainline, setMainline] = useState(false),
    [canWriteFull, setCanWriteFull] = useState(false),
    [full, setFull] = useState(false),
    [dcfr, setDcfr] = useState(false),
    [goal, setGoal] = useState(""),
    [rounds, setRounds] = useState("64"),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [plan, setPlan] = useState<GpuPlan>(),
    [planned, setPlanned] = useState("");
  useEffect(() => {
    let current = true;
    void connectAnalysis()
      .then((c) => {
        if (current) {
          setMainline(c.residentDcfr === true);
          setCanWriteFull(trial && c.residentDirectFull === true);
          setDcfr(c.residentDcfr === true);
        }
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, []);

  useEffect(() => {
    onBusy(busy);
    return () => onBusy(false);
  }, [busy, onBusy]);
  useEffect(() => {
    if (!reuse) return;
    let live = true;
    void residentRequest<ResidentCatalog>({ op: "catalog" })
      .then((list) => {
        if (!live) return;
        const a = list.find((x) => x.id === reuse);
        if (!a) {
          setMessage("没有找到原存档，请确认当前局面。");
          return;
        }
        setSource(a);
        setDcfr(a.algorithm === "DCFR");
        setGoal(a.target === null ? "" : String(a.target));
        setRounds(String(a.limit));
        setCap(String(a.cap));
      })
      .catch((e) => {
        if (live) setMessage(String(e));
      });
    return () => {
      live = false;
    };
  }, [reuse]);
  function open(key: ResidentKey) {
    onOpen({ id: key.id, manifest: key.manifest });
  }
  const directFull = canWriteFull && dcfr && !source && !reuse && full;
  const config = JSON.stringify([
    source?.id,
    draft,
    cap,
    rounds,
    goal,
    dcfr,
    directFull,
  ]);
  async function submit(op: "plan" | "solve") {
    if (disabled || busy) return;
    setBusy(true);
    if (op === "plan") {
      setPlan(undefined);
      setPlanned("");
    }
    setMessage(op === "plan" ? "正在检查行动树和可用显存…" : "");
    try {
      const request = gpuRequest(draft, source, rounds, cap, dcfr, goal);
      if (op === "plan") {
        const r = await residentRequest<GpuPlan>({ op, request, directFull });
        setPlan(r);
        setPlanned(r.supported ? config : "");
        setMessage(
          r.supported ? "显存预检通过" : "显存不足，请提高预算或缩小树",
        );
      } else {
        const started = performance.now();
        const update = (state: ResidentProgress) =>
          setRunning({ started, state });
        update({ stage: "preflight", rounds: 0, limit: Number(rounds) });
        const result = await residentRequest<ResidentKey | { study: string }>(
          {
            op,
            request,
            directFull,
            originalRanges: source ? undefined : residentRanges(draft),
          },
          update,
        );
        if ("study" in result) location.assign(url(result.study));
        else open(result);
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "GPU 请求失败。");
    } finally {
      setRunning(undefined);
      setBusy(false);
    }
  }
  useEffect(() => {
    setMessage("");
    setPlan(undefined);
    setPlanned("");
  }, [config]);
  return (
    <section className="run-gpu">
      {source && (
        <div className={s.actions}>
          <Board cards={source.board} small />
          <span>
            旧档输入 · 底池 {source.pot / 100} bb · 后手 {source.stack / 100} bb
            · OOP {source.counts[0]} / IP {source.counts[1]}
          </span>
          <button
            disabled={disabled || busy}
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
        className="gpu-options"
        disabled={disabled || busy}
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
        <label>
          时间上限 · 秒
          <input
            type="number"
            min={1}
            max={600}
            disabled={!!source}
            aria-label="GPU 时间上限"
            value={source ? 180 : draft.maxSeconds}
            onChange={(e) => update("maxSeconds", e.target.value)}
          />
        </label>
      </fieldset>
      {canWriteFull && !reuse && !source && (
        <div className={s.output}>
          <label>
            保存方式
            <select
              aria-label="GPU 保存方式"
              disabled={!dcfr || busy}
              value={directFull ? "full" : "rlp"}
              onChange={(e) => setFull(e.target.value === "full")}
            >
              <option value="rlp">保留策略源档 RLP</option>
              <option value="full">直接生成研究档 S3 Full</option>
            </select>
          </label>
          <small>
            Full 直接入库。需要参考锁或 GPU 工作区时请选择
            RLP，之后仍可生成研究档。
          </small>
        </div>
      )}
      <p>
        {goal && Number(rounds) > checkpointStride(Number(rounds))
          ? "每 " +
            checkpointStride(Number(rounds)) +
            " 轮及末轮检查，首次达到目标即停"
          : goal
            ? "末轮检查目标"
            : "按设定轮数运行"}{" "}
      </p>
      {!mainline && <p role="alert">请更新 GPU 引擎后再求解或重算旧档。</p>}

      <div className="cs-row gpu-actions">
        {mainline && (
          <button
            disabled={disabled || busy}
            onClick={() => void submit("plan")}
          >
            预检资源
          </button>
        )}
        <button
          disabled={disabled || busy || !mainline || planned !== config}
          className="cc-primary"
          onClick={() => void submit("solve")}
        >
          开始分析并保存
        </button>

        <WorkbenchGuide topic="gpu" label="求解说明" />
      </div>
      {plan && (
        <dl className="resource-plan">
          <dt>公共节点</dt>
          <dd>{plan.nodes.toLocaleString()}</dd>
          <dt>预计显存</dt>
          <dd>{plan.requiredMiB} MiB</dd>
          <dt>可用显存预算</dt>
          <dd>{plan.availableMiB} MiB</dd>
          <dt>{directFull ? "预计 Full 大小" : "预计策略大小"}</dt>
          <dd>{plan.archiveMiB} MiB</dd>
        </dl>
      )}
      {plan && dcfr && (
        <small>
          私牌共享与到达缓冲
          {plan.handSharing
            ? "节省 " + plan.layoutSavedMiB?.toFixed(1) + " MiB"
            : "未启用"}
          {plan.minimumCommitMiB &&
            " · 编码最低提交余量 " + plan.minimumCommitMiB + " MiB"}
        </small>
      )}
      {message && (
        <strong
          role="status"
          className={planned === config ? "plan-ok" : undefined}
        >
          {message}
        </strong>
      )}
      {running && (
        <ResidentProgressPanel {...running} directFull={directFull} />
      )}
      <details>
        <summary>计算条件与质量</summary>
        <p>
          翻牌起算 · 无抽水 · 每街最多 4 次普通加注，首次下注不计。跟平后 SPR ≤ 1.5
          时额外允许全下。GPU 检查值不能独立证明收敛。
        </p>
      </details>
    </section>
  );
}
