import { requestRiverLeaf,useRiverCardBatch } from "./useRiverCardBatch";
import type { BatchItem } from "./river-card-batch";
import { useEffect, useMemo, useRef, useState, type ComponentProps } from "react";
import type { OfflineShowdownEquity, OfflineRiverAction, OfflineRiverResult, OfflineTurnView } from "../../../contracts/solver/offline-turn-source";
import { Board } from "../../shared/ui";
import { actionLabel } from "./action-label";
import { HuResearchWorkbench } from "./HuResearchWorkbench";
import { buildOfflineRangeDetails } from "./offline-range-details";
import { comboHand } from "./workbench-data";
import { entryWeightedLineReach, restoreRiverEntryWeight } from "./entry-weighted-line-reach";
import s from "./RealAnalysisPage.module.css";

type Props = ComponentProps<typeof HuResearchWorkbench>;
const suit = { c: "♣", d: "♦", h: "♥", s: "♠" } as Record<string, string>;
const cardName = (card: string) => card[0] + suit[card[1]];
const title = "本机离线解库";
const reachText = (v:number|null|undefined) => v!=null&&Number.isFinite(v) ? (100*v).toPrecision(4)+"%" : "未归档";

const riverAction = (a: OfflineRiverAction, stack?:number) => a.toCbb === null ? a.action :
  (a.toCbb===stack?"AllIn":a.action) + "(" + a.toCbb + ")";
const riverBoardId = (view: OfflineTurnView | undefined) => view?.kind === "river"
  ? [view.identity,view.path.join("."),view.publicBoard.join("")].join(":") : undefined;
function useLocalRiver(view:OfflineTurnView|undefined,study:string,profile:string|null) {
  const id=riverBoardId(view);
  const [state,set] = useState<{id?:string;status:"loading"|"ready"|"error"|"cancelled";value?:OfflineRiverResult;error?:string}>();
  const active = useRef<AbortController | undefined>(undefined);
  useEffect(()=>()=>{active.current?.abort();active.current=undefined;},[id]);
  const cancel = () => {
    active.current?.abort();
    active.current=undefined;
    set({id,status:"cancelled"});
  };
  const start = async () => {
    if (!id || !view?.canResolveRiver || active.current) return;
    const a = new AbortController();active.current=a;
    set({id,status:"loading"});
    try{
      const value=await requestRiverLeaf(view,study,profile,a.signal);
      if (!a.signal.aborted && active.current===a) set({id,status:"ready",value});
    } catch(e) {
      if (!a.signal.aborted && active.current===a) set({id,status:"error",error:e instanceof Error?e.message:"RIVER_PROVIDER_FAILED"});
    } finally {
      if (active.current===a) active.current=undefined;
    }
  };
  return {current:state?.id===id?state:undefined,start,cancel};
}

export function OfflineTurnWorkbenchSource({ study,profile,initialPath }: {
  study:string;profile:string|null;initialPath:string|null;
}) {
  const [path,setPath] = useState<number[]|null>(() =>
    initialPath!==null && /^(?:[0-9]{1,2}(?:[.][0-9]{1,2}){0,19})?$/.test(initialPath)
      ? initialPath ? initialPath.split(".").map(Number) : []
      : null
  );
  const [player, setPlayer] = useState<0 | 1 | null>(null);
  const [metric, setMetric] = useState<Props["metric"]>("strategy");
  const [filter, setFilter] = useState<{
    id: string;
    value: NonNullable<Props["filters"]>;
  }>();
  const [hero, setHero] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [state, setState] = useState<{
    loading: boolean;
    view?: OfflineTurnView;
    error?: string;
  }>({ loading: true });
  const pathKey = path?.join(".") ?? null;
  useEffect(() => {
    const a = new AbortController();
    const q = new URLSearchParams({ board: study });
    if(profile!==null)q.set("profile",profile);
    if (pathKey !== null) q.set("path", pathKey);
    if (player !== null) q.set("player", String(player));
    setState({ loading: true });
    void fetch("/api/analysis/offline-turn?" + q, {
      signal: a.signal,
      cache: "no-store",
    })
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw Error(data.message ?? "本机离线档不可用。");
        if (data.sourceKind !== "offline-turn-policy/1")
          throw Error("不支持的归档结果来源。");
        if (!a.signal.aborted)
          setState({ loading: false, view: data as OfflineTurnView });
      })
      .catch((e) => {
        if (!a.signal.aborted)
          setState({ loading: false, error: String(e.message ?? e) });
      });
    return () => a.abort();
  }, [study,profile,pathKey,player,refresh]);
  const view = state.view;
  const riverSolve = useLocalRiver(view,study,profile);
  const batch=useRiverCardBatch(view,state.loading,study,profile);
  const singleResult=riverSolve.current?.value;
  const localResult = singleResult ?? batch.get(view);
  useEffect(()=>{
    if(!view||!singleResult)return;
    try {batch.remember(view,singleResult);}catch { /* Still available for this single open. */ }
  },[view,singleResult]);
  const [localTrail,setLocalTrail] = useState<{requestId:string;indices:number[] }>();
  const trail = localTrail && localTrail.requestId===localResult?.requestId ? localTrail.indices : [];
  const localNodes = useMemo(()=>new Map((localResult?.nodes??[]).map(n=>[n.id,n])),[localResult]);
  let localNode = localResult ? localNodes.get(localResult.rootNodeId) : undefined;
  const localLabels: string[] = [], localPaid = [0,0];
  for (const i of trail) {
    const edge = localNode?.actions[i];
    if (!localNode || !edge) break;
    if(edge.toCbb!==null) localPaid[localNode.actor]=edge.toCbb;
    else if (edge.action==="Call") localPaid[localNode.actor]=localPaid[1-localNode.actor];
    localLabels.push(actionLabel(riverAction(edge,localResult?.stackCbb)));
    localNode=localNodes.get(edge.child);
  }
  const localIdentity = localResult ? localResult.riverFrameSha256 + ":" + localResult.requestId : undefined;
  const localEntryMass = localResult?.schema === "river-local-result/2" &&
    view?.inputWeightOrigin === "fo10-preflop-input/1" && view.kind === "river" && localNode
    ? view.riverEntryMass?.[localNode.actor] : undefined;
  const localRows = useMemo(() => {
    if(!localNode) return [];
    const mass = localNode.rows.reduce((sum,r)=>sum+r.reach*r.compatibleMass,0);
    return localNode.rows.map(r => {
      const joint = r.reach*r.compatibleMass;
      return { combo:r.hand, hand:comboHand(r.hand), conditionalProbability:mass>0?joint/mass:null,
        ownReachWeight:restoreRiverEntryWeight(r.reach, localEntryMass) ?? r.reach,
        compatibleMass:joint,allocation:r.frequencies,equity:null,
        evBb:r.evCbb===null?null:r.evCbb/100,
        actionEvBb:r.actionEvCbb.every((v):v is number=>v!==null)?r.actionEvCbb.map(v=>v/100):null,
        availability:joint>0?"available":"unreachable" };
    });
  },[localNode,localEntryMass]);
  const [requestedEquity, requestEquity] = useState(false);
  const [equity, setEquity] = useState<{ key: string; response?: OfflineShowdownEquity; error?: string }>();
  const equityKey = view?.kind === "decision" && !view.conditionalStudy
    ? [view.identity,view.path.join("."),view.player].join(":")
    : undefined;
  useEffect(() => {
    if (!requestedEquity || !equityKey || !view || view.player === undefined) return;
    const a = new AbortController();
    const q = new URLSearchParams({ board:study,path:view.path.join("."),player:String(view.player) });
    if(profile!==null)q.set("profile",profile);
    setEquity({key:equityKey});
    void fetch("/api/analysis/offline-turn/equity?" + q, {signal:a.signal,cache:"no-store"})
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw Error(d.code ?? "EQUITY_FAILED");
        if (d.method !== "exact-showdown-reached-range/1" || d.identity !== view.identity ||
          d.key !== study || d.path.join(".") !== view.path.join(".") ||
          d.board.join(",") !== view.publicBoard.join(",") || d.player !== view.player) {
          throw Error("EQUITY_IDENTITY_MISMATCH");
        }
        if (!a.signal.aborted) setEquity({key:equityKey,response:d as OfflineShowdownEquity});
      })
      .catch((e) => {
        if (!a.signal.aborted) setEquity({key:equityKey,error:String(e.message)});
      });
    return () => a.abort();
  }, [requestedEquity,equityKey,view,study,profile]);
  const values = useMemo(
    () => new Map((equity?.key === equityKey ? equity?.response?.results : undefined)?.map(r => [r.combo,r.equity])),
    [equity,equityKey],
  );
  const equityStatus = !equityKey ? "unavailable" : equity?.key === equityKey && equity?.response
    ? "ready" : equity?.key === equityKey && equity?.error ? "error" : requestedEquity ? "loading" : "idle";
  const rows = useMemo(
      () =>
        (view?.rows ?? []).map((row) => ({
          ...row,
          hand: comboHand(row.combo),
          equity: values.get(row.combo) ?? null,
        })),
      [view,values],
    );
  const provenance=view?.provenance;
  const conditionalStudy=view?.conditionalStudy;
  const labels = (view?.steps ?? []).map((step) => {
    if (step.card) return "发牌 " + cardName(step.card);
    const a = step.action;
    return actionLabel(
      a === "Bet" || a === "Raise" ? (step.allIn ? "AllIn" : a) + "(" + step.sizeCbb + ")" : a,
    );
  });
  const turnPath: Props["turnPath"] = view?.steps.map((s, i) =>
    s.card
      ? { kind: "deal", card: s.card }
      : { kind: "action", index: view.path[i] },
  );
  const kind: Props["kind"] =
    localResult ? localNode ? "decision" : "terminal" :
    view?.kind === "decision" || view?.kind === "chance"
      ? view.kind
      : view?.kind === "fold" || view?.kind === "terminal"
        ? "terminal"
        : "unavailable";
  const actor = localResult ? localNode?.actor ?? null : view?.actor ?? null,
    selected = localResult ? actor??0 : view?.player ?? player ?? actor ?? 0;
  const identity = localIdentity ?? view?.identity ?? study;
  const currentFilter = identity + ":" + pathKey + ":" + trail.join(".") + ":" + selected;
  const route = (index: number) => {
    if (localResult && localNode?.actions[index]) {
      setLocalTrail({requestId:localResult.requestId,indices:[...trail,index]});
      setHero("");
      setMetric("strategy");
      return;
    }
    if (view && !localResult) {
      setHero("");
      setPlayer(null);
      setPath([...view.path, index]);
      setMetric("strategy");
      requestEquity(false);
    }
  };
  const river = view?.kind === "river";
  const terminal = view?.terminalEvBb;
  const prior = view?.actionHistory?.priorAction;
  const entryReach=useMemo(()=>{
    if (localResult) {
      if (!view || !localNode || localEntryMass === undefined ||
          !localNode.rows.every(row => restoreRiverEntryWeight(row.reach, localEntryMass) !== undefined)) return;
      return entryWeightedLineReach(localRows, view.publicBoard);
    }
    if ((view?.conditionalStudy || view?.inputWeightOrigin === "fo10-preflop-input/1") && view.kind === "decision" && view.rows)
      return entryWeightedLineReach(view.rows, view.publicBoard);
  },[view,localResult,localNode,localEntryMass,localRows]);
  const lineReach = useMemo(() => {
    if (!view?.lineReachInputs) return undefined;
    const result = new Map<
      string,
      { denominator: number; numerator: number }
    >();
    for (const entry of view.lineReachInputs) {
      const hand = comboHand(entry.combo);
      const sums = result.get(hand) ?? { denominator: 0, numerator: 0 };
      sums.denominator += entry.denominator;
      sums.numerator += entry.numerator;
      result.set(hand, sums);
    }
    return Object.fromEntries(
      [...result].map(([hand, r]) => [
        hand,
        r.denominator > 0 ? Math.min(1, r.numerator / r.denominator) : null,
      ]),
    );
  }, [view]);
  const details =
    localResult ? "EV 从河牌开始计算，单位 bb。仅适用于这个分支的到达范围与原树菜单；不是整棵树的 EV。" :
    river && Array.isArray(view.reachCombos)
      ? "底池 " +
        view.potBb +
        " bb；OOP/IP 剩余 " +
        view.stacksBb.join(" / ") +
        " bb；双方有效到达 " +
        view.reachCombos.join(" / ") +
        " 个组合。"
      : terminal
        ? "中心化终局收益 OOP / IP：" + terminal.join(" / ") + " bb。"
        : undefined;
  const chance =
    view?.kind === "chance" ? (
      <section className={s.chance} aria-label="合法公共牌">
        <p className={s.muted}>
          {conditionalStudy ? "选择一张河牌，查看已训练的该出张策略。" : view.publicBoard.length === 4
            ? "此局面只保存到转牌；选择河牌后可查看交接信息。"
            : "从已解树选择下一张公共牌，选牌后可查看按双方范围重建的发牌概率。"}{" "}
        </p>
        <div className={s.chanceCards}>
          {(view.menu ?? []).map(
            (c) =>
              c.card && (
                <button
                  key={c.card}
                  type="button"
                  aria-label={"选择公共牌 " + c.card}
                  onClick={() => route(c.index)}
                >
                  <Board cards={[c.card]} />
                </button>
              ),
          )}
        </div>
      </section>
    ) : undefined;
  const batchCounts={ready:0,failed:0,cancelled:0} as Record<string,number>;
  for(const item of batch.current?.items??[])if(item.stage in batchCounts)batchCounts[item.stage]++;
  function status(item:BatchItem){
    if(item.stage==="ready")return "已校验完成";
    if(item.stage==="failed")return "失败";
    if(item.stage==="cancelled")return "已取消";
    if(item.stage==="running")return "正在计算";
    return "未运行";
  }
  const count=view?.riverBatch?.length??0;
  const batchActions=view?.kind==="chance" && view.publicBoard.length===4 ? (
    <section className="hu-river-batch-options" aria-label="河牌计算方式">
      <p>{"默认单张：点一张河牌后按「河牌局部重算」。"}</p>
      {count>0 ? <>
        {!batch.current?.active&&
          <button type="button" onClick={()=>void batch.start()}>
            {(batch.current?"继续未完成河牌":"全部合法河牌")+" ("+count+" 张)"}
          </button>}
        {batch.current?.active&&<button type="button" onClick={batch.cancel}>{"取消全部河牌"}</button>}
        <p>{count+"张按序计算，新算粗估 "+Math.ceil(count*.5)+"–"+Math.ceil(count*3)+" 秒（单张样例参考，不是承诺）。"}</p>
        {batch.current && <>
          <p role="status">{"已校验 "+batchCounts.ready+" / "+count+" · 失败 "+batchCounts.failed+" · 已取消 "+batchCounts.cancelled}</p>
          {batch.current.reason==="RIVER_BATCH_CACHE_LIMIT"&&<p role="alert">{"本页会话缓存达到上限，已停止剩余求解，已校验的结果仍可查看。"}</p>}
          <details><summary>{"各河牌进度"}</summary>
            <ul className="hu-river-batch-state">
              {batch.current.items.map(item=><li key={item.card} data-river-card={item.card} data-batch-stage={item.stage} title={item.error}>{cardName(item.card)} {status(item)}</li>)}
            </ul>
          </details>
        </>}
      </> : <p>{"该档案或路径尚未启用全部河牌重算。单张能力仍以选中案例为准。"}</p>}
    </section>
  ):undefined;
  const riverControls = river && !localResult && (
    <div aria-label="河牌局部重算">
      <p>{provenance ? "这份动态树只保存到转牌；可以查已选河牌的到达范围。" : "保留此前行动、双方到达范围、底池和原河牌下注菜单。OOP 首动仍按原树固定过牌。"}</p>
      {view.riverProtocol==="river-local-request/2" &&
        <p>{"按原动态树规则求解，首动不锁过牌；此处 EV 仅对当前河牌局部博弈有效。"}</p>}
      {!view.canResolveRiver ? <p>{provenance ? "本机尚未配置与该动态档案匹配的河牌求解器。" : "本机未配置已验证的 CUDA 河牌求解器。"}</p> :
        batch.current?.active ? (
          <><p role="status">{"同一行动线的河牌正在按序计算；已校验的牌可直接查看。"}</p>
            <button type="button" onClick={batch.cancel}>{"取消全部河牌"}</button></>
        ) : riverSolve.current?.status === "loading" ? (
          <><p role="status">正在进行本机河牌局部重算…</p><button type="button" onClick={riverSolve.cancel}>取消</button></>
        ) : (
          <>
            {riverSolve.current?.status === "error" && <p role="alert">河牌局部重算未完成。 ({riverSolve.current.error})</p>}
            {riverSolve.current?.status === "cancelled" && <p role="status">已取消河牌局部重算。</p>}
            <button type="button" onClick={() => void riverSolve.start()}>河牌局部重算</button>
          </>
        )}
    </div>
  );
  const [wantRanges,setWantRanges]=useState(false);
  const rangeKey = view ? [view.identity, view.path.join("."), view.publicBoard.join(",")].join(":") : undefined;
  const [bilateral,setBilateral]=useState<{key:string; value?:ReturnType<typeof buildOfflineRangeDetails>; error?:string}>();
  useEffect(() => {
    if (!wantRanges || !rangeKey || view?.kind!=="decision" || localResult) return;
    const stop=new AbortController();
    const readSeat=async (seat:0|1, equity:boolean=false) => {
      const q=new URLSearchParams({board:study,path:view.path.join("."),player:String(seat)});
      if(profile!==null)q.set("profile",profile);
      const response=await fetch("/api/analysis/offline-turn"+(equity?"/equity":"")+"?"+q,{signal:stop.signal,cache:"no-store"});
      if(!response.ok)throw Error(equity?"权益暂不可用。":"未能读取本节点双方范围。");
      const data = await response.json();
      const board = equity ? data.board : data.publicBoard;
      if(data.identity!==view.identity || data.key!==study || data.player!==seat ||
          data.path?.join(".")!==view.path.join(".") || board?.join(",")!==view.publicBoard.join(","))
        throw Error("范围身份不匹配。");
      return data;
    };
    void (async()=>{
      const sides=await Promise.all([readSeat(0),readSeat(1)]) as [OfflineTurnView,OfflineTurnView];
      if(!stop.signal.aborted)setBilateral({key:rangeKey,value:buildOfflineRangeDetails(sides)});
      if(!view.conditionalStudy){
        try {
          const first=await readSeat(0,true),second=await readSeat(1,true);
          if(!stop.signal.aborted)setBilateral({key:rangeKey,value:buildOfflineRangeDetails(sides,[first,second])});
        } catch { /* Range remains authoritative; unsupported equity stays null. */ }
      }
    })().catch((e)=>{if(!stop.signal.aborted)setBilateral({key:rangeKey,error:String(e.message??e)});});
    return ()=>stop.abort();
  },[wantRanges,rangeKey,study,profile,localResult,refresh]);
  const ranges=bilateral && bilateral.key===rangeKey ? bilateral.value?.series : undefined;
  const rangeError=bilateral && bilateral.key===rangeKey ? bilateral.error : undefined;
  useEffect(()=>{
    if(!view || state.loading)return;
    const next=new URL(location.href);
    if(next.searchParams.get("offlinePath")===view.path.join(".")) return;
    next.searchParams.set("offlinePath",view.path.join("."));
    history.replaceState(history.state,"",next);
  },[view,state.loading]);
  return (
    <main aria-label="本机离线解库研究" className="hu-offline-research">
    <section aria-label="离线档案来源">
      <a href="/solver/real">返回研究工作台</a>
      <strong>{conditionalStudy ? "GPU 条件研究 · "+conditionalStudy.rounds+" 轮" : provenance ? "GPU 动态树 · "+provenance.rounds+" 轮" : title}</strong>
      <p>{conditionalStudy?.flopPrefix==="check-check"
        ? "翻牌 BB 过牌 → SB 过牌 → 当前条件转牌。未覆盖其他翻牌行动线。"
        : conditionalStudy ? "从已记录的转牌范围起算。" : "翻牌、转牌来自已保存策略；河牌续解仅属于当前到达分支。"}</p>
      {conditionalStudy && <p>逐手 EV 与权益未归档；整棵翻牌的绝对到达率未归档。</p>}
      {view?.conditionalReachSummary && <p>{`从条件入口算：本方权重保留 ${reachText(view.conditionalReachSummary.ownRetention)}，双边相容到达（给定牌面） ${reachText(view.conditionalReachSummary.jointGivenBoard)}。`}</p>}
      {view?.actionHistory && <p>{`从本档入口算：行动概率 ${reachText(view.actionHistory.actionProduct)} · 含发牌 ${reachText(view.actionHistory.fullProduct)}`}</p>}
      {details&&<p>{details}</p>}
      {requestedEquity && equityStatus === "error" && <button type="button" onClick={()=>setRefresh(n=>n+1)}>重试摊牌权益</button>}
      {requestedEquity && equityStatus === "unavailable" && <p>此档案未保存此节点的摊牌权益。</p>}
      {riverControls}
    </section>
    <HuResearchWorkbench
      archive={{
        identity, notice: view?.conditionalStudy
          ? "条件转牌与河牌；统计从本档入口算起。整棵翻牌绝对到达率未归档。"
          : "离线档案；未归档的 EV、权益不显示为零。",
        ranges, rangeError, requestRanges: () => setWantRanges(true), lineReach: entryReach ?? lineReach,
      }}
      priorActionKey={prior ? identity + ":" + pathKey : undefined}
      loadPriorAction={
        prior
          ? async () => ({ ...prior, action: actionLabel(prior.action) })
          : undefined
      }
      rows={localResult ? localRows : rows}
      path={[...(view?.path ?? path ?? []),...trail]}
      turnPath={turnPath && [...turnPath,...trail.map(index=>({kind:"action" as const,index}))]}
      pathLabels={[...labels,...localLabels]}
      board={view?.publicBoard ?? []}
      pot={localResult ? (localResult.potCbb+localPaid[0]+localPaid[1])/100 : view?.potBb??null}
      remainingStacksBb={localResult
        ? [(localResult.stackCbb - localPaid[0]) / 100, (localResult.stackCbb - localPaid[1]) / 100]
        : view?.stacksBb?.length === 2 ? [view.stacksBb[0], view.stacksBb[1]] : null}
      publicDeal={view?.kind === "chance" ? view.menu?.flatMap(c => c.card ? [{
        card: c.card, allowed: c.frequency == null || c.frequency > 0,
        onPick: () => route(c.index),
      }] : []) : undefined}
      player={selected}
      actor={actor}
      kind={kind}
      actions={
        localResult ? localNode?.actions.map(a=>riverAction(a,localResult.stackCbb))??[] :
        view?.kind === "decision" ? (view.menu ?? []).map((m) => m.action) : []
      }
      sizeContext={
        localResult ?
          {actor,potBb:(localResult.potCbb+localPaid[0]+localPaid[1])/100,investedBb:localPaid.map(c=>c/100),bigBlind:100}
          : view?.kind === "decision"
          ? {
              actor,
              potBb: view.potBb,
              investedBb: view.investedBb ?? [0, 0],
              bigBlind: 100,
            }
          : undefined
      }
      evScale={1}
      loading={state.loading}
      error={state.error}
      hero={hero}
      metric={metric}
      filters={filter?.id === currentFilter ? filter.value : undefined}
      onFilters={(value) => setFilter({ id: currentFilter, value })}
      onMetric={(next) => {
        if (next === "equity") requestEquity(true);
        setMetric(next);
      }}
      onPlayer={(p) => {if(!localResult)setPlayer(p);}}
      onInspect={setHero}
      onContinue={route}
      onDepth={(depth) => {
        if(view && depth < view.path.length-(view.kind==="river"?1:0))batch.cancel();
        if (localResult && view && depth >= view.path.length) {
          setLocalTrail({requestId:localResult.requestId,indices:trail.slice(0,depth-view.path.length)});
          setHero("");
          setMetric("strategy");
        } else if (view) {
          setPath(view.path.slice(0, depth));
          setPlayer(null);
          setHero("");
        }
      }}
      onRefresh={() => setRefresh((v) => v + 1)}
      chance={<>{chance}{batchActions}</>}
      reportOpen={false}
    />
    </main>
  );
}
