import { setupDiagnostic, setupLabel } from "../../i18n/study-setup";
import type { DraftUpdate } from "./StudyTreeEditor";
import { gameRules } from "../../../contracts/solver/game-spec";
import type { GpuPlan } from "./gpu-adapter";
import type { GpuResource } from "../../../contracts/solver/gpu-preflight";
import { precisionLabel } from "./resident-precision-label";
import { size } from "./study-file-info";
import { useEffect, useState, useRef } from "react";
import { useDesktopComputeJobs, requestComputeRefresh } from "../../app/ComputeJobs";
import { WorkbenchGuide } from "./WorkbenchGuide";
import { ResidentProgressPanel } from "./ResidentProgress";
import type { ResidentProgress } from "../../../runtime/engines/resident-progress";
import type { ResidentCatalog } from "../../../runtime/engines/resident-flop";
import { url } from "./study-file-info";
import { trial } from "./compact-api";
import { gpuStorageSelection, matchesStoragePlan } from "./storage-selection";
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
  ResidentRequestError,
  residentRanges,
  type ResidentKey,
} from "./gpu-adapter";
import type { Mode as ReducedMode, ReducedSaveRecovery as Recovery } from "../../../runtime/engines/resident-archive";

import type { TrainingCancelReply } from "../../../runtime/engines/resident-training-cancel";

type Output = "rlp" | "full" | ReducedMode;
const resourceLabel = (): Record<GpuResource["kind"], string> => ({
  vram: setupLabel("显存预算"),
  commit: setupLabel("主机可提交内存"),
  encoding: setupLabel("单个编码任务内存"),
  disk: setupLabel("目标盘空间"),
  library: setupLabel("研究库剩余配额"),
});

// Older workers may only report the effective resource row. Do not infer
// device free memory, reserve or GPU identity from that row.
type VramMeasurements = {
  userCapBytes: number;
  cudaFreeBytes: number;
  nvmlFreeBytes: number;
  reserveBytes: number;
  estimatedGpuBufferBytes: number;
  runtimeMarginBytes: number;
  requiredBytes: number;
  effectiveAvailableBytes: number;
  deviceName?: string;
};

function PreflightResources({plan}: {plan: GpuPlan}) {
  const measured = (plan as GpuPlan & {vram?: VramMeasurements}).vram;
  const vram = plan.resources.find(row => row.kind === "vram");
  const valid = measured && [measured.userCapBytes, measured.cudaFreeBytes,
    measured.nvmlFreeBytes, measured.reserveBytes, measured.estimatedGpuBufferBytes,
    measured.runtimeMarginBytes, measured.requiredBytes, measured.effectiveAvailableBytes]
    .every(value => Number.isSafeInteger(value) && value >= 0);
  const free = valid ? Math.min(measured.cudaFreeBytes, measured.nvmlFreeBytes) : undefined;
  const required = vram?.requiredBytes;
  const available = vram?.availableBytes;
  const deficit = required !== undefined && available !== undefined ? Math.max(0, required-available) : undefined;
  const budgetBlocked=valid && measured.requiredBytes>measured.userCapBytes;
  const memoryBlocked=valid && measured.requiredBytes>Math.max(0,free!-measured.reserveBytes);
  const headline = budgetBlocked && memoryBlocked ? "显存上限与实际可用显存均不足" :
    budgetBlocked ? "设定的显存上限不足" : memoryBlocked ? "设备当前可用显存不足" :
    deficit ? "有效显存不足，具体限制未报告" : plan.supported ? "预检通过" : "预检未通过";
  const rows = plan.resources.filter(row => row.kind !== "vram");
  const metric = (label: Parameters<typeof setupLabel>[0], bytes: number | undefined, key: string) => (
    <div data-vram-metric={key}>
      <span>{setupLabel(label)}</span>
      <b title={bytes===undefined?undefined:bytes.toLocaleString()+" B"}>{bytes===undefined?setupLabel("回执未提供"):size(bytes)}</b>
    </div>
  );
  return <section className={s.preflight} data-preflight-result={plan.supported?"pass":"blocked"}
    aria-label={setupLabel("GPU 预检资源")}>
    <header>
      <strong role="status">{setupLabel(headline)}</strong>
      <span>{setupLabel("GPU 型号")} · {valid && measured.deviceName ? measured.deviceName : setupLabel("回执未提供")}</span>
    </header>
    <div className={s.vramMetrics}>
      {metric("估算所需显存",required,"required")}
      {metric("设定的显存上限",valid?measured.userCapBytes:undefined,"cap")}
      {metric("设备当前空闲显存",free,"free")}
      {metric("扣除预留后的有效显存",available,"available")}
      {metric("显存缺口",deficit,"deficit")}
    </div>
    {!plan.supported&&<p>{setupLabel("未开始求解；没有自动转 CPU 或缩小行动树。")}{budgetBlocked?" "+setupLabel("可核对显存上限。"):""}{memoryBlocked?" "+setupLabel("请释放设备显存或手动简化行动树。"):""}</p>}
    {rows.length>0&&<details className={s.preflightDetails} open={rows.some(r=>r.requiredBytes>r.availableBytes)||undefined}>
      <summary>{setupLabel("其他预检资源")}</summary>
      <table className={s.resources}>
        <thead><tr><th scope="col">{setupLabel("资源")}</th><th scope="col">{setupLabel("需要")}</th><th scope="col">{setupLabel("可用 / 上限")}</th><th scope="col">{setupLabel("结果")}</th></tr></thead>
        <tbody>{rows.map(({kind,requiredBytes,availableBytes})=>{
          const blocked=requiredBytes>availableBytes;
          return <tr key={kind} data-blocked={blocked}><th scope="row">{resourceLabel()[kind]}</th>
            <td title={requiredBytes.toLocaleString()+" B"}>{size(requiredBytes)}</td>
            <td title={availableBytes.toLocaleString()+" B"}>{size(availableBytes)}</td>
            <td>{blocked?setupLabel("不足"):setupLabel("通过")}</td></tr>;
        })}</tbody>
      </table>
    </details>}
    {valid&&<details className={s.preflightDetails}><summary>{setupLabel("显存估算明细")}</summary>
      <div className={s.vramMetrics}>
        {metric("GPU 缓冲区估算",measured.estimatedGpuBufferBytes,"buffers")}
        {metric("运行余量",measured.runtimeMarginBytes,"margin")}
        {metric("设备保留显存",measured.reserveBytes,"reserve")}
      </div>
    </details>}
  </section>;
}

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
  const globalJobs=useDesktopComputeJobs();
  const alive=useRef(true);
  useEffect(()=>{alive.current=true;return ()=>{alive.current=false;};},[]);
  const [running, setRunning] = useState<{
    started: number;
    state: ResidentProgress;
  }>();

  const [source, setSource] = useState<ResidentCatalog[number]>(),
    [reuseDismissed,setReuseDismissed]=useState(false),
    [cap, setCap] = useState("4096"),
    [mainline, setMainline] = useState(false),
    [canWriteFull, setCanWriteFull] = useState(false),
    [canReduce, setCanReduce] = useState(false),
    [output,setOutput] = useState<Output>("full"),
    [storageReady,setStorageReady]=useState(false),
    [archiveByteAudit,setArchiveByteAudit]=useState(false),
    [nativeProfiles,setNativeProfiles]=useState<readonly import("../../../contracts/solver/storage-target").StorageProfile[]>([]),
    [useLegacySave,setUseLegacySave]=useState(false),
    [qualityAudit,setQualityAudit]=useState(false),
    [recovery,setRecovery] = useState<Recovery>(),
    [dcfr, setDcfr] = useState(false),
    [goal, setGoal] = useState(""),
    [rounds, setRounds] = useState("64"),
    [replaySeconds, setReplaySeconds] = useState("180"),
    [cancel, setCancel] = useState<{id: string; pending: boolean; note: string}>(),
    [preflightSeconds, setPreflightSeconds] = useState<string>(),
    [busy, setBusy] = useState(false),
    [preflightController,setPreflightController]=useState<AbortController>(),
    [message, setMessage] = useState(""),
    [preflightFailure,setPreflightFailure]=useState(false),
    [plan, setPlan] = useState<GpuPlan>(),
    [planned, setPlanned] = useState("");
  useEffect(() => {
    let current = true;
    void connectAnalysis()
      .then((c) => {
        if (current) {
          setMainline(c.residentDcfr === true);
          setCanWriteFull(trial && c.residentDirectFull === true);
          setCanReduce(trial && c.residentReducedSave === true);
          setNativeProfiles(c.residentStorageTargets??[]);
          setStorageReady(true);
          if(!reuse)setDcfr(c.residentDcfr === true);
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
    setReuseDismissed(false);
    setSource(undefined);
  },[reuse]);
  useEffect(() => {
    if (!reuse||reuseDismissed) return;
    let live = true;
    void residentRequest<ResidentCatalog>({ op: "catalog" })
      .then((list) => {
        if (!live) return;
        const a = list.find((x) => x.id === reuse && !x.pending);
        if (!a) {
          setMessage(setupLabel("没有找到原存档，请确认当前局面。"));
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
  }, [reuse,reuseDismissed]);
  function useCurrentSpot(){
    setSource(undefined);
    setReuseDismissed(true);
    setDcfr(mainline);
    setOutput("full");
    setUseLegacySave(false);
    setMessage("");
  }
  function open(key: ResidentKey) {
    onOpen({ id: key.id, manifest: key.manifest });
  }
  const otherLive=globalJobs?.jobs.some(j=>j.engine==="gpu"&&j.status==="running");
  const preflightLimit=preflightSeconds??(source?"180":"30");
  const storage = gpuStorageSelection({ready:storageReady,mode:output,dcfr,archiveReplay:!!source,
    profiles:nativeProfiles,legacyFull:canWriteFull,legacyReduced:canReduce,useLegacy:useLegacySave,
    byteAudit:archiveByteAudit,qualityAudit});
  const {targetIntent,directFull,reducedArchive,independentByteReadback}=storage;
  const controlsBusy=disabled||busy||!!otherLive;
  const runBlocked=controlsBusy||!!storage.blocked||!!(reuse&&!reuseDismissed&&!source);
  const config = JSON.stringify([
    source?.id,
    source ? replaySeconds : undefined,
    draft,
    cap,
    rounds,
    goal,
    dcfr,
    directFull,
    reducedArchive,
    independentByteReadback,
    targetIntent,
    preflightLimit,
  ]);
  async function submit(op: "plan" | "solve") {
    if (runBlocked) return;
    setBusy(true);
    setRecovery(undefined);
    setCancel(undefined);
    setPreflightFailure(false);
    const controller=op==="plan"?new AbortController():undefined;
    if (op === "plan") {
      setPreflightController(controller);
      setPlan(undefined);
      setPlanned("");
    }
    setMessage(op === "plan" ? setupLabel("正在检查行动树和可用显存…") : "");
    try {
      const request = gpuRequest(draft, source, rounds, cap, dcfr, goal, Number(preflightLimit), Number(replaySeconds));
      if (op === "plan") {
        const r = await residentRequest<GpuPlan>({ op, request, directFull, reducedArchive, independentByteReadback, targetIntent },undefined,undefined,controller?.signal);
        if(!matchesStoragePlan(targetIntent,r.targetIntent)) throw Error(setupLabel("资源预检未确认所选存储路径，请更新求解器。"));
        setPlan(r);
        setPlanned(r.supported ? config : "");
        setMessage("");
      } else {
        const started = performance.now();
        const update = (state: ResidentProgress) => {
          if(alive.current) setRunning({ started, state });
        };
        update({ stage: "preflight", rounds: 0, limit: Number(rounds) });
        requestComputeRefresh();
        const result = await residentRequest<ResidentKey | { study: string } | Recovery>(
          {
            op,
            request,
            directFull, reducedArchive, independentByteReadback,targetIntent,
            originalRanges: source ? undefined : residentRanges(draft),
          },
          update,
        );
        requestComputeRefresh();
        if(!alive.current) return;
        if ("study" in result && !("status" in result && result.status === "registered-open-failed")) location.assign(url(result.study));
        else if ("status" in result) {
          setRecovery(result);
          setPlanned(""); // Retry the saved strategy, not the original solve.
          setMessage(result.status === "registered-open-failed" ? setupLabel("研究档已入库，但首次打开失败。") :
            setupLabel("GPU 训练已完成，原始 RLP 已保留。") + (result.reason === "disk" ? setupLabel("磁盘或库空间不足。") :
              result.reason === "binding" ? setupLabel("转存的来源校验未通过。") : setupLabel("整树转存或登记未完成。")));
        } else open(result);
      }
    } catch (error) {
      requestComputeRefresh();
      if(!alive.current)return;
      if(op==="plan"&&!controller?.signal.aborted)setPreflightFailure(true);
      setMessage(controller?.signal.aborted?setupLabel("已取消资源预检，未开始求解。"):error instanceof Error ? error.message : setupLabel("GPU 请求失败。"));
    } finally {
      setPreflightController(undefined);
      setRunning(undefined);
      setBusy(false);
    }
  }
  async function cancelTraining(id: string) {
    setCancel({id, pending:true, note:setupLabel("正在请求停止训练…")});
    try {
      const reply = await residentRequest<TrainingCancelReply>({op:"cancel-training",jobId:id});
      setCancel({id, pending:true, note:reply.status === "requested" ? setupLabel("已请求停止，等待引擎回执…") :
        reply.status === "protected" ? setupLabel("训练阶段已结束，不中断保存。") : setupLabel("没有匹配的运行作业，请以本次回执或研究库为准。")});
    } catch (error) {
      setCancel({id, pending:false, note:error instanceof Error ? error.message : setupLabel("取消请求未确认，可重试。")});
    }
  }
  async function retrySaved(r:Recovery) {
    if (busy || disabled) return;
    if (r.status === "registered-open-failed") {location.assign(url(r.study)); return;}
    setBusy(true);
    setMessage(setupLabel("正在从已保留的 RLP 转存，无需重新求解…"));
    try {
      const started=performance.now();
      const saved=await residentRequest<{study:string}>({op:"archive", ...r.source, storageMode:r.mode},
        state=>setRunning({started,state}));
      requestComputeRefresh();
      if(alive.current) location.assign(url(saved.study));
    } catch (error) {
      requestComputeRefresh();
      if(!alive.current)return;
      // The manual archive API also distinguishes registration from first open.
      setMessage(error instanceof Error ? error.message : setupLabel("转存未完成，原始策略仍在研究库。"));
      if (error instanceof ResidentRequestError && error.code === "CUDA_FULL_SAVED") setRecovery(undefined);
    } finally {setRunning(undefined);setBusy(false);}
  }
  useEffect(() => {
    setRecovery(undefined);
    setMessage("");
    setPreflightFailure(false);
    setPlan(undefined);
    setPlanned("");
  }, [config]);
  return (
    <section className="run-gpu" data-solve-active={!!running || busy || undefined}>
      {source && (
        <div className={s.actions}>
          <Board cards={source.board} small />
          <span>{setupLabel("旧档输入 · 底池 ")}{source.pot / 100}{setupLabel(" bb · 后手 ")}{source.stack / 100} bb
            · OOP {source.counts[0]} / IP {source.counts[1]}
          </span>
          <button
            disabled={controlsBusy}
            onClick={() => {
              setSource(undefined);
              setReuseDismissed(true);
              setDcfr(mainline);
              setOutput("full");
              setUseLegacySave(false);
              setMessage("");
            }}
          >{setupLabel("使用当前局面")}</button>
        </div>
      )}
      {reuse&&!reuseDismissed&&!source&&<button disabled={controlsBusy} onClick={useCurrentSpot}>{setupLabel("使用当前局面")}</button>}
      <fieldset
        className="gpu-options"
        disabled={disabled||busy||!!otherLive}
        onChange={() => setMessage("")}
      >
        {mainline && (
          <label>{setupLabel("求解算法")}<select
              aria-label={setupLabel("GPU 求解算法")}
              value={dcfr ? "DCFR" : "CFR+"}
              onChange={(e) => {setDcfr(e.target.value === "DCFR");setUseLegacySave(false);}}
            >
              <option value="DCFR">{setupLabel("DCFR · 转河 E6M9")}</option>
              <option value="CFR+">{setupLabel("CFR+ · 全街 FP32")}</option>
            </select>
          </label>
        )}
        <label>
          {goal ? setupLabel("轮数上限") : setupLabel("固定轮数")}
          <input
            type="number"
            aria-label={goal ? setupLabel("GPU 轮数上限") : setupLabel("GPU 固定轮数")}
            min={1}
            max={dcfr ? dcfrMaxRounds : 512}
            value={rounds}
            onChange={(e) => setRounds(e.target.value)}
          />
        </label>
        <label>{setupLabel("显存上限 · MiB")}<input
            type="number"
            aria-label={setupLabel("GPU 显存上限")}
            min={1}
            max={10240}
            value={cap}
            onChange={(e) => setCap(e.target.value)}
          />
        </label>
        {mainline && (
          <label>{setupLabel("半 NashConv · 底池 %")}<input
              type="number"
              aria-label={setupLabel("GPU 半 NashConv 目标")}
              min={0}
              max={100}
              step="any"
              placeholder={setupLabel("留空跑满")}
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
            />
          </label>
        )}
        <label>{setupLabel("求解时限（含准备）/ 秒")}<input
            type="number"
            min={1}
            max={600}
            aria-label={setupLabel("GPU 时间上限")}
            value={source ? replaySeconds : draft.maxSeconds}
            onChange={(e) => source ? setReplaySeconds(e.target.value) : update("maxSeconds", e.target.value)}
          />
        </label>
        <label>{setupLabel("预检时限 / 秒")}<input type="number" min={1} max={600} step={1}
            disabled={busy} aria-label={setupLabel("GPU 资源预检时限")}
            value={preflightLimit} onChange={e=>setPreflightSeconds(e.target.value)} />
        </label>
      </fieldset>
      {mainline && (!reuse||reuseDismissed) && !source && (
        <div className={s.output}>
          <label>{setupLabel("保存方式")}<select
              aria-label={setupLabel("GPU 保存方式")}
              disabled={disabled||busy||!!otherLive}
              value={output}
              onChange={(e) => {setOutput(e.target.value as Output);setUseLegacySave(false);}}
            >
              <option value="rlp">{setupLabel("仅保留原始策略 RLP")}</option>
              <option value="full">{setupLabel("直接生成研究档 S3 Full")}</option>
              <option value="standard">{setupLabel("标准整树 S3 Standard")}</option>
              <option value="compact">{setupLabel("精简整树 S3 Compact")}</option>
            </select>
          </label>
          {((storage.legacy&&output!=="rlp")||directFull||targetIntent)&&
            <fieldset className={s.saveOptions}>
              <legend>{setupLabel("保存与校验选项")}</legend>
              {storage.legacy&&output!=="rlp"&&<label>
                <input type="checkbox" disabled={disabled||busy||!!otherLive} checked={useLegacySave} onChange={e=>setUseLegacySave(e.target.checked)}/>
                <span>{setupLabel(output==="full"?"使用旧版 Full 保存（兼容）":"使用旧版 RLP 转存（兼容）")}</span>
              </label>}
              {targetIntent&&<label>
                <input type="checkbox" disabled={busy} checked={qualityAudit} onChange={e=>setQualityAudit(e.target.checked)}/>
                <span>{setupLabel("独立高精度数值复核（可选）")}</span>
              </label>}
              {(directFull||targetIntent)&&<label>
                <input type="checkbox" disabled={busy} checked={archiveByteAudit} onChange={e=>setArchiveByteAudit(e.target.checked)}/>
                <span>{setupLabel("全存档字节校验（可选）")}</span>
              </label>}
            </fieldset>}
          {storage.blocked==="unavailable"&&<small role="alert">{setupLabel("当前引擎未确认直接保存支持。请选择明确的兼容路径或 RLP，或更新求解器。")}</small>}
          {storage.blocked==="algorithm"&&<small role="alert">{setupLabel("所选算法仅支持明确选择 RLP；整树研究档需要 DCFR。")}</small>}

        </div>
      )}
      <p>
        {goal && Number(rounds) > checkpointStride(Number(rounds))
          ? setupLabel("每 ") +
            checkpointStride(Number(rounds)) +
            setupLabel(" 轮及末轮检查，首次达到目标即停")
          : goal
            ? setupLabel("末轮检查目标")
            : setupLabel("按设定轮数运行")}{" "}
      </p>
      <small data-rule-profile={gameRules.resident.id}>
        {source
          ? setupLabel("旧档重算使用原始冻结规则。")
          : setupLabel("新研究最低下注 ") + gameRules.resident.minBetCbb / 100 + setupLabel(" bb；不合法尺度会被过滤。")} {setupLabel("GPU 跟平后 SPR ≤ 1.5 时额外允许全下，与 CPU 菜单树可能不同。")}</small>
      {!mainline && <p role="alert">{setupLabel("请更新 GPU 引擎后再求解或重算旧档。")}</p>}

      <div className="cs-row gpu-actions">
        {mainline && (
          <button
            disabled={runBlocked}
            onClick={() => void submit("plan")}
          >{setupLabel("预检资源")}</button>
        )}
        {running?.state.canCancelTraining && running.state.jobId && (
          <button disabled={cancel?.id === running.state.jobId && cancel.pending}
            onClick={() => void cancelTraining(running.state.jobId!)}>{setupLabel("取消 GPU 训练")}</button>
        )}
        {running?.state.canCancelTraining && cancel && cancel.id === running.state.jobId &&
          <span role="status">{setupDiagnostic(cancel.note)}</span>}
        {preflightController && <button onClick={()=>preflightController.abort()}>{setupLabel("取消预检")}</button>}
        <button
          disabled={runBlocked || !mainline || planned !== config}
          className="cc-primary"
          onClick={() => void submit("solve")}
        >{setupLabel("开始分析并保存")}</button>

        <WorkbenchGuide topic="gpu" label={setupLabel("求解说明")} />
      </div>
      {plan&&<PreflightResources plan={plan}/>}
      {preflightFailure&&message&&!plan&&(
        <section className={s.preflight} data-preflight-result="unknown" aria-label={setupLabel("GPU 预检资源")}>
          <header><strong role="status">{setupLabel("资源预检未通过")}</strong></header>
          <p>{setupDiagnostic(message)}</p>
          <p>{setupLabel("本次没有有效资源回执；所需与可用显存未知。未开始求解。")}</p>
        </section>
      )}
      {plan && (
        <dl className="resource-plan">
          <dt>{setupLabel("预检训练存储")}</dt>
          <dd>{plan.precision ? setupDiagnostic(precisionLabel[plan.precision.mode]) : setupLabel("回执未提供")}</dd>
          {plan.precision?.stateBytes !== undefined && <>
            <dt>{setupLabel("常驻训练表")}</dt>
            <dd title={plan.precision.stateBytes.toLocaleString() + " B"}>{size(plan.precision.stateBytes)}</dd>
          </>}
          <dt>{setupLabel("公共节点")}</dt>
          <dd>{plan.nodes.toLocaleString()}</dd>
          <dt>{targetIntent?setupLabel("预计档案大小"):directFull ? setupLabel("预计 Full 大小") : setupLabel("预计策略大小")}</dt>
          <dd>{size(plan.archiveBytes)}</dd>
        </dl>
      )}
      {plan?.workerCommitRejected && !plan.resources.some(
        (row) => (row.kind === "commit" || row.kind === "encoding") &&
          row.requiredBytes > row.availableBytes,
      ) && (
        <p role="alert">{setupLabel("引擎曾因编码内存不足拒绝，本次复测已恢复。请重新预检。")}</p>
      )}
      {plan?.handSharing && dcfr && (
        <small>{setupLabel("私牌共享与到达缓冲节省 ")}{plan.layoutSavedMiB.toFixed(1)} MiB</small>
      )}
      {message && !preflightFailure && (
        <strong
          role="status"
          className={planned === config ? "plan-ok" : undefined}
        >
          {setupDiagnostic(message)}
        </strong>
      )}
      {recovery && <div className={s.actions}>
        <button disabled={controlsBusy} onClick={() => void retrySaved(recovery)}>
          {recovery.status === "registered-open-failed" ? setupLabel("打开已保存研究") : setupLabel("从原始策略重试转存")}
        </button>
        <small>{setupLabel("原策略 ")}{recovery.source.manifest.slice(0,12)}{setupLabel(" · 也可从研究库恢复")}</small>
      </div>}
      {running && (
        <ResidentProgressPanel {...running} directFull={directFull} />
      )}
      <details>
        <summary>{setupLabel("计算条件与质量")}</summary>
        <p>{setupLabel("翻牌起算 · 无抽水 · 每街最多 4 次普通加注，首次下注不计。跟平后 SPR ≤ 1.5 时额外允许全下。GPU 检查值不能独立证明收敛。")}</p>
        {mainline && <p>{setupLabel("DCFR 保留 FP32 运算与翻牌训练表，仅转牌、河牌的遗憾值和累计策略权重用 E6M9 存储。CFR+ 的训练表各街均为 FP32。此选择同时改变算法，不是独立精度开关。训练存储不等于存档格式，也不保证特定 EV 误差。")}</p>}
      </details>
    </section>
  );
}
