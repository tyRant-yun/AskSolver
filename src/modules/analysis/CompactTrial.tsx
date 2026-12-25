import { useProductLocale } from "../../i18n/product-locale";
import { setupDiagnostic, setupLabel } from "../../i18n/study-setup";
import { useState, useEffect, useRef } from "react";
import { useDesktopComputeJobs, requestComputeRefresh } from "../../app/ComputeJobs";
import { gameRules } from "../../../contracts/solver/game-spec";
import { call } from "./compact-api";
import { size, url } from "./study-file-info";
import { cpuRequest, reasons, stages, type State } from "./cpu-adapter";
import { CpuArchiveProgress } from "./CpuArchiveProgress";
import type { StudyDraft } from "./study-templates";
import { cpuStorageSelection, matchesStoragePlan, type CpuStorageMode, cpuStoragePreferenceKey, readCpuStoragePreferences, preferredCpuStorage, type CpuStoragePreference } from "./storage-selection";
import { nativeFreezeProtocol, adaptiveCadenceProtocol, type CpuOptionalFeatures, type CpuJobOptions } from "../../../contracts/solver/cpu-optional";
export function CompactControls({
  draft,
  boardSize,
  busy,
  onBusy,
}: {
  draft: StudyDraft;
  boardSize: number;
  busy: boolean;
  onBusy: (busy: boolean) => void;
}) {
  const {locale}=useProductLocale();
  const globalJobs=useDesktopComputeJobs();
  const launched=useRef<string|undefined>(undefined);
  const [preferences, setPreferences] = useState(()=>{try{return readCpuStoragePreferences(localStorage.getItem(cpuStoragePreferenceKey));}catch{return {};}}),
    [audit, setAudit] = useState(false),
    [byteAudit,setByteAudit]=useState(false),
    [features, setFeatures] = useState<CpuOptionalFeatures>({}),
    [preferNative, setPreferNative] = useState(true),
    [storageReady,setStorageReady]=useState(false),
    [adaptive, setAdaptive] = useState(false),
    [bits, setBits] = useState(16),
    [threads, setThreads] = useState(0),
    [max, maxThreads] = useState(0),
    [s, set] = useState<State>(),
    [err, error] = useState(""),
    [checked, check] = useState(""),
    [wait, lock] = useState(false);
  const selection=preferredCpuStorage(boardSize,storageReady,features,preferences);
  const {mode,useLegacy:useLegacySave}=selection;
  function chooseStorage(choice:CpuStoragePreference){
    if(boardSize!==3&&boardSize!==4&&boardSize!==5)return;
    const next={...preferences,[boardSize]:choice};
    setPreferences(next);
    try{localStorage.setItem(cpuStoragePreferenceKey,JSON.stringify(next));}catch{/* Choice remains available in this session. */}
    if(choice.mode==="policy")setAudit(false);
  }
  const street = boardSize === 5 ? setupLabel("河牌") : boardSize === 4 ? setupLabel("转牌") : setupLabel("翻牌");
  const workers = boardSize === 5 ? 1 : threads;
  const storage=cpuStorageSelection({ready:storageReady,mode,boardSize,bits,features,useLegacy:useLegacySave,preferNative,
    byteAudit,qualityAudit:audit});
  const {target,archiveMode,nativeExport}=storage;
  const options: CpuJobOptions = {
    ...(target?{targetIntent:target}:{}),
    ...(nativeExport ? {nativeExport:true} : {}),
    ...(adaptive ? {qualityCadence:{profile:"adaptive-v1",maxGap:50}} : {}),
  };
  const adaptiveInvalid = adaptive && !(Number(draft.targetQuality)>0);
  const signature = JSON.stringify([
    { ...draft, name: undefined },
    mode,
    bits,
    workers,
    audit,
    options,
  ]);
  const active =
    !!s && !["idle", "planned", "saved", "failed"].includes(s.stage);
  const otherLive=globalJobs?.jobs.some(j=>j.engine==="cpu"&&j.status==="running"&&j.id!==s?.id);
  const disabled = busy || active || wait || otherLive;
  useEffect(() => {
    onBusy(active || wait);
    return () => onBusy(false);
  }, [active, wait, onBusy]);
  useEffect(() => {
    let alive = true;
    void Promise.all([call("capabilities"), call("status", { owner: "desktop" })])
      .then(([c, st]) => {
        if (!alive) return;
        maxThreads(c.threads);
        setThreads(c.threads);
        setFeatures({
          ...(c.nativeFreeze===nativeFreezeProtocol?{nativeFreeze:nativeFreezeProtocol}:{}),
          ...(c.adaptiveCadence===adaptiveCadenceProtocol?{adaptiveCadence:adaptiveCadenceProtocol}:{}),
          ...(Array.isArray(c.storageTargets)?{storageTargets:c.storageTargets}:{}),
        });
        setStorageReady(true);
        if (!["idle", "planned", "saved", "failed"].includes(st.stage)) {
          set(st);
        }
      })
      .catch((e) => error(String(e)));
    return () => {
      alive = false;
    };
  }, []);
  useEffect(() => {
    if (!active) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const id = s?.id;
    const poll = async () => {
      try {
        const st = await call("status", { id, owner: "desktop" });
        if (!live) return;
        if (!id || st.id !== id) throw Error(setupLabel("计算作业身份不符，正在重连"));
        error("");
        set(st);
        if (st.stage === "saved" && st.key && launched.current===st.id) location.assign(url(st.key));
        if (["idle", "planned", "saved", "failed"].includes(st.stage)) return;
      } catch (e) {
        if (!live) return;
        // A transient disconnection cannot release the run button or replace
        // this job's identity. Keep polling this job, never another one.
        error(String(e));
      }
      if (live) timer = setTimeout(() => void poll(), 450);
    };
    timer = setTimeout(() => void poll(), 450);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [active, s?.id]);
  async function act(action: "plan" | "run") {
    if(storage.blocked)return;
    lock(true);
    error("");
    set(undefined);
    try {
      const st = await cpuRequest(action, draft.name.trim() ? draft : { ...draft, name: setupLabel("未命名研究") }, archiveMode, bits, workers, street, mode==="policy"?false:audit, options);
      if(action==="plan"&&st.stage==="planned"&&(!matchesStoragePlan(target,st.plan?.targetIntent)||
          nativeExport!==(st.plan?.sourceSpoolEncoding===nativeFreezeProtocol)))
        throw Error(setupLabel("资源预检未确认所选存储路径，请更新求解器。"));
      check(signature);
      if(action==="run") {launched.current=st.id;requestComputeRefresh();}
      set(st);
    } catch (e) {
      error(String(e));
    } finally {
      lock(false);
    }
  }
  const p = s?.plan;
  const ok =
    checked === signature && s?.stage === "planned" && p && !p.blocked.length;
  const status =
    (s?.stage === "failed"
      ? reasons[s.message!] || s.message
      : stages[s?.stage ?? ""]) || "";
  return (
    <section className="compact-run">
      {active && <strong>{s?.name}</strong>}
      <div className="cc-options">
        <label>{setupLabel("存储模式")}<select
            disabled={disabled}
            value={mode}
            onChange={(e) => chooseStorage({mode:e.target.value as CpuStorageMode,useLegacy:false})}
          >
            <option value="compact">{setupLabel("精简")}</option>
            <option value="standard">{setupLabel("标准")}</option>
            <option value="full">{setupLabel("完整")}</option>
            {boardSize===3&&(features.storageTargets?.includes("policy-lossless-1")||mode==="policy")&&<option value="policy" disabled={!features.storageTargets?.includes("policy-lossless-1")}>{setupLabel("策略优先（EV/EQ 按需计算）")}</option>}
          </select>
        </label>
        <label>{setupLabel("训练表")}<select
            disabled={disabled}
            value={bits}
            onChange={(e) => {
              const value=Number(e.target.value);
              setBits(value);
            }}
          >
            <option value={16}>{setupLabel("16 位")}</option>
            <option value={32}>{setupLabel("32 位")}</option>
            <option value={8}>{setupLabel("8 位 · 实验")}</option>
          </select>
        </label>
        <label>{setupLabel("线程数")}<input
            type="number"
            min={1}
            max={boardSize === 5 ? 1 : max}
            disabled={disabled || !max || boardSize === 5}
            value={workers}
            onChange={(e) => setThreads(Number(e.target.value))}
          />
        </label>
      </div>
      <small data-rule-profile={gameRules.compact.id}>{setupLabel("新研究最低下注 ")}{gameRules.compact.minBetCbb / 100}{setupLabel(" bb；不合法尺度会被过滤。 CPU 按菜单添加加注和全下，不自动加入低 SPR 全下。")}</small>
      {mode==="policy" && <small data-policy-storage-notice role="note">
        {locale==="en"?"Complete three-street strategy and reach. EV/EQ calculated on demand; For Node Lock, choose a valued archive before solving.":"完整三街策略和到达率。EV/EQ 按需计算；需要节点锁定时，请在求解前选择有值档。"}
      </small>}
      {bits === 8 && <p>{setupLabel("8 位会使小概率行动舍入为零，可能影响收敛。")}</p>}
      {err && <p role="alert">{setupDiagnostic(err)}</p>}
      {adaptiveInvalid && <p role="alert">{setupLabel("自适应精度检查需要正的目标误差")}</p>}
      {checked === signature && p && (
        <dl className="resource-plan">
          <dt>{setupLabel("公共节点")}</dt>
          <dd>{p.nodes.toLocaleString()}</dd>
          <dt>{setupLabel("峰值内存 / 可用")}</dt>
          <dd>
            {size(p.ram)} / {size(p.room)}
          </dd>
          <dt>{setupLabel("预计档案大小")}</dt>
          <dd>{size(p.estimate)}</dd>
          <dt>{setupLabel("临时磁盘峰值")}</dt>
          <dd>{size(p.disk)}</dd>
          {p.sourceSpoolEncoding===nativeFreezeProtocol && p.spoolBytes!==undefined && (
            <><dt>{setupLabel("原生宽度临时策略文件")}</dt><dd>{size(p.spoolBytes)}</dd></>
          )}
          {p.encoderWorkers !== undefined && (
            <><dt>{setupLabel("预计编码线程")}</dt><dd>{p.encoderWorkers}</dd></>
          )}
        </dl>
      )}
      {(active || checked === signature || s?.stage === "failed") && (
        <div role="status">
          <strong className={ok ? "plan-ok" : undefined}>{setupDiagnostic(status)}</strong>
          {active && s?.cancelRequested && (
            <span>{setupLabel("已请求取消，等待引擎退出")}</span>
          )}
          {s?.stage === "failed" && s.failedPhase && (
            <span>{setupLabel("停止阶段：")}{setupDiagnostic(stages[s.failedPhase] ?? s.failedPhase)}
              {s.failedPhaseElapsedMs !== undefined && (
                <> · {setupLabel("本阶段已用时 ")}{Math.floor(s.failedPhaseElapsedMs / 1000)}{setupLabel(" 秒")}</>
              )}
            </span>
          )}
          {active && s?.saveResources && ["encoding", "saving"].includes(s.stage) && (
            <>
              {!(s.stage === "saving" && s.saveProgress) && (
                <span> · {setupLabel("编码线程")} {s.saveResources.encoderWorkers}</span>
              )}
              {s.saveResources.encoderFallback && <span>{setupLabel("内存余量不足，使用单线程编码")}</span>}
            </>
          )}
          {active && s?.saveProgress && s.stage === "saving" && (
            <CpuArchiveProgress progress={s.saveProgress} />
          )}
          {s?.stage === "failed" && s.failedPhase === "saving" && s.saveProgress && (
            <CpuArchiveProgress progress={s.saveProgress} stopped />
          )}
          {active && s?.data?.iteration && ["running", "iteration", "quality", "check"].includes(s.stage) && (
            <span>
              　{s.data.iteration} / {s.roundsLimit}{setupLabel(" 轮")}</span>
          )}
          {active && s?.data?.half_cbb && ["running", "iteration", "quality", "check"].includes(s.stage) && (
            <span>{setupLabel("　半 NashConv ")}{Number(s.data.half_cbb).toFixed(3)} cbb</span>
          )}
          {active && s?.phaseStartedAt !== undefined &&
            !["running", "iteration", "quality"].includes(s.stage) && (
            <span title={setupLabel("当前阶段已过去的时间，不是预计剩余时间")}>{setupLabel("当前阶段 ")}{Math.max(0, Math.floor((Date.now() - s.phaseStartedAt) / 1000))}{setupLabel(" 秒")}</span>
          )}
          {active && !(s?.stage === "saving" && s.saveProgress) && (
            <progress
              aria-label={setupLabel(s?.stage === "saving" ? "已写入档案块" : s?.stage === "iteration" ? "训练轮数" : "任务进度")}
              max={s?.stage === "saving" ? s.total : s?.stage === "iteration" ? s.roundsLimit : undefined}
              value={
                s?.stage === "saving" && s.total !== undefined && s.done !== undefined && s.done < s.total
                  ? s.done
                  : s?.stage === "iteration"
                    ? Number(s.data?.iteration)
                    : undefined
              }
            />
          )}
          {p?.blocked.map((x) => (
            <p role="alert" key={x}>
              {setupDiagnostic(reasons[x] || x)}
            </p>
          ))}
        </div>
      )}
      <div className="cs-row">
        {!active&&storageReady&&mode!=="policy"&&(useLegacySave||!features.storageTargets?.includes(`s3-valued-${mode}/1`))&&(
          <label className="cpu-audit"><input type="checkbox" disabled={disabled} checked={useLegacySave} onChange={e=>chooseStorage({mode,useLegacy:e.target.checked})}/>{setupLabel("使用旧版 CPU 保存（兼容）")}</label>)}
        {!active&&storage.blocked==="unavailable"&&<small role="alert">{setupLabel("当前引擎未确认所选存储路径。请更新求解器或明确选择兼容路径。")}</small>}
        {!active&&storage.blocked==="street"&&<small role="alert">{setupLabel("策略优先仅支持翻牌起算。")}</small>}
        {!active && storage.nativeAvailable && (
          <label className="cpu-audit" title={setupLabel("减少临时策略文件，不增加策略量化误差，不保证最终存档缩小或计算提速。")}>
            <input type="checkbox" disabled={disabled} checked={nativeExport}
              onChange={(e)=>setPreferNative(e.target.checked)} />{setupLabel("原生宽度落盘（无损）")}
          </label>
        )}
        {!active&&storageReady&&bits!==32&&!storage.nativeAvailable&&<small>{setupLabel("当前引擎不支持原生宽度落盘，将使用无损 FP32 临时策略文件。")}</small>}
        {!active && features.adaptiveCadence && (
          <label className="cpu-audit" title={setupLabel("实验性调整精度检查间隔，训练精度和目标不变，最终轮仍检查。")}>
            <input type="checkbox" disabled={disabled || (!adaptive && !(Number(draft.targetQuality)>0))}
              checked={adaptive} onChange={(e)=>setAdaptive(e.target.checked)} />{setupLabel("自适应精度检查（实验）")}
          </label>
        )}
        {!active && target && (
          <label className="cpu-audit"><input type="checkbox" disabled={disabled} checked={byteAudit} onChange={e=>setByteAudit(e.target.checked)}/>
            {setupLabel("全存档字节校验（可选）")}</label>)}
        {!active && mode!=="policy" && (
          <label className="cpu-audit" title={setupLabel("额外读取存档，复核策略与 EV。耗时和内存计入预检。")}>
            <input type="checkbox" disabled={disabled} checked={audit} onChange={(e) => setAudit(e.target.checked)} />{setupLabel(target?"独立高精度数值复核（可选）":"独立复核存档")}</label>
        )}
        {active ? (
          <button
            disabled={s?.cancelRequested}
            onClick={() =>
              void call("cancel", { id: s?.id }).then(
                (st) => {
                  if (st.id !== s?.id) { error(setupLabel("计算作业身份不符，正在重连")); return; }
                  set((prev) =>
                    prev && prev.id === st.id &&
                    !["idle", "planned", "saved", "failed"].includes(prev.stage)
                      ? st : prev,
                  );
                  if (st.stage === "saved" && st.key && launched.current===st.id) location.assign(url(st.key));
                },
                (e) => error(String(e)),
              )
            }
          >{setupLabel("取消计算")}</button>
        ) : (
          <>
            <button
              disabled={
                disabled ||
                !!storage.blocked || adaptiveInvalid ||
                !Number.isInteger(workers) ||
                workers < 1 ||
                workers > max
              }
              onClick={() => void act("plan")}
            >{setupLabel("预检资源")}</button>
            <button
              className="cc-primary"
              disabled={!ok || disabled || !!storage.blocked || adaptiveInvalid}
              onClick={() => void act("run")}
            >{setupLabel("开始分析并保存")}</button>
          </>
        )}
      </div>
    </section>
  );
}
