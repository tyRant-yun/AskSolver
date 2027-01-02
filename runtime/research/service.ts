import {dirname} from "node:path";
import { theoryRepository } from "./theory.ts";
import type { z } from "zod";
import {
  researchOperations as operations,
  readOperations,
  researchVersion,
  type ResearchOperation,
  type ResearchReply,
} from "../../contracts/research.ts";
import type { OfflineStudies } from "../analysis/offline-study.ts";
import { readerFailure } from "./reader-issues.ts";
import { observations, problem, type Cpu } from "./observe.ts";
import { sharedView, viewEvidence } from "./context.ts";
import { tutor } from "./tutor.ts";
import { publicLockDetail } from "./lock-budget.ts";
import { embeddedAgent, type LocalView } from "./embedded.ts";
import { presentation } from "./presentation.ts";
import {presentationTarget} from "../../contracts/research-harness.ts";
import { researchAccess } from "./access.ts";
import { rangePreview } from "./model.ts";
import { checkedSheet, requireDecision } from "./contributions.ts";
import { bindEvidence } from "./evidence.ts";
import { classCardFacts, comboCardFacts } from "./card-facts.ts";
import { comboMetricsEvidence } from "./metric-facts.ts";
import { analyzeRange,contrastRange,readRangeSnapshot,validateRangeSnapshot,rangeClassificationVersion,type RangeSnapshot } from "./range-matrix.ts";
import { rangeLineage } from "./range-lineage.ts";
import { physicalDeals, readerCapabilities,reportSupport } from "./reader-capabilities.ts";
import {equityEvidence,readReachedEquity} from "./equity-evidence.ts";
import {actionResponse} from "./action-response.ts";
import { lockService } from "./lock.ts";
import { policySolveStreets,newNodeLockUnavailable } from "./policy-solve.ts";
import { createRangeSnapshotCache } from "./evidence-cache.ts";
import { hash } from "../store.ts";
import type { AgentTraceFactory } from "./dev-trace.ts";

export function researchService(
  studies: OfflineStudies,
  allowed: () => boolean,
  cpu?: Cpu,
  resolveProfile?: Parameters<typeof embeddedAgent>[3],
  knowledgeFile?: string,
  traceFactory?: AgentTraceFactory,
  platform?: import("../desktop-platform.ts").DesktopPlatform,
) {
  const knowledge = theoryRepository(knowledgeFile);
  const access = researchAccess();
  const viewer = presentation();
  const read = observations(studies, cpu, id=>reportSupport(studies,id,true));
  const solveStreets=()=>policySolveStreets(cpu);
  const lockReady=()=>!!(cpu?.policyLockSource&&cpu.host?.policyHost?.policyWindow);
  const context = sharedView();
  const evidence = viewEvidence(read);
  // Only an explicitly scoped, live embedded attempt may retain a read snapshot.
  // CLI/MCP/HTTP without this internal context remain one-shot authenticated reads.
  const attemptCaches=new WeakMap<LocalView,{scope:string;cache:ReturnType<typeof createRangeSnapshotCache<RangeSnapshot>>}>();
  function attemptScope(local?:LocalView):string|undefined{
    if(!local||!local.guardRead||!local.signal||local.signal.aborted)return undefined;
    const scope="authorizationScopeSha256" in local?local.authorizationScopeSha256:undefined;
    return typeof scope==="string"&&/^[a-f0-9]{64}$/.test(scope)?scope:undefined;
  }
  function attemptCache(local:LocalView,scope:string){
    let entry=attemptCaches.get(local);
    if(!entry||entry.scope!==scope){
      entry?.cache.clear();entry={scope,cache:createRangeSnapshotCache<RangeSnapshot>()};attemptCaches.set(local,entry);
      const active=entry;local.signal!.addEventListener("abort",()=>{active.cache.clear();if(attemptCaches.get(local)===active)attemptCaches.delete(local)},{once:true});
    }
    return entry.cache;
  }

  let locks: ReturnType<typeof lockService> | undefined;
  let recoveryFailed = false;
  if (cpu?.solveSource) {
    try {
      locks = lockService(cpu, allowed, undefined, platform);
    } catch {
      // Preserve the journal for recovery and keep unaffected study readers usable.
      recoveryFailed = true;
      console.warn(
        "Research compute disabled: unable to recover local experiments.",
      );
    }
  }
  async function invoke(
    tool: ResearchOperation,
    raw: unknown,
    compute: boolean,
    local?: LocalView,
    signal?: AbortSignal,
  ) {
    if (!Object.hasOwn(operations, tool))
      throw problem("UNKNOWN_TOOL", "未知研究操作");
    if (!allowed() || (!compute && !readOperations.has(tool)))
      throw problem("INFORMATION_RESTRICTED", "当前授权不允许执行此操作");
    function parse<K extends ResearchOperation>(key: K) {
      const input = operations[key].safeParse(raw);
      if (!input.success)
        throw problem(
          "INVALID_INPUT",
          "请检查参数 " + input.error.issues[0].path.join("."),
        );
      return input.data as z.infer<(typeof operations)[K]>;
    }
    switch (tool) {
      case "theory.lookup":
        return knowledge.lookup(parse(tool).topic);
      case "theory.search":
        return knowledge.search(parse(tool));
      case "capabilities.get": {
        const {studyId}=parse(tool);
        const current=local?.focus;
        if(current&&studyId&&current.studyId!==studyId)
          throw problem("INFORMATION_RESTRICTED","请先切换到要核对能力的研究。");
        const activeStudy=current?.studyId??studyId;
        local?.guardRead?.();
        const {reports,equity,scope}=await readerCapabilities(studies,cpu,read,activeStudy);
        local?.guardRead?.();
        if(local&&current!==local.focus)throw problem("VIEW_UNAVAILABLE","当前画面已切换");
        return {
          version: researchVersion,
          permissions: compute ? "compute" : "read",
          recoveryFailed,
          context: { sharing: local ? !!local.focus : context.live() },
          presentation: {
            active: !!local || viewer.live(),
            panels: ["strategy","ranges","composition","lineage", ...(reports.evBreakdown?["ev"]:[]), ...(reports.chance?["report"]:[])],
            confirmation: "shown",
          },
          solve:
            locks && compute && solveStreets().length
              ? {
                  seats: ["OOP", "IP"],
                  streetOrder: ["flop", "turn", "river"],
                  engine: "compact-cpu",
                  storage:{profile:"policy-lossless-1",startStreets:solveStreets(),valueCoverage:"strategy-reach-only/fixed-policy-lazy"},
                  amount: "bb",
                  bet: "percent of pot",
                  raises: "shared raises or both oopRaises and ipRaises; % after calling, x raise-to, jam",
                  maxSeconds: 600,
                  maxRounds: 1000,
                  threads: cpu?.threadLimit,
                }
              : null,
          operations: [
            ...[...readOperations].filter(op=>op==="range.equity"?equity.verification!=="unavailable":
              op==="chance.report"?reports.chance||reports.dealProbabilities:op==="combo.contributions"?reports.contributions:true),
            ...(compute && locks ? ["job.get", "job.list", "job.cancel"] : []),
            ...(compute && locks && solveStreets().length ? ["solve.preview", "solve.submit"] : []),
            ...(compute && locks && lockReady() ? ["constraint.preview", "experiment.submit"] : []),
          ],
          lock: locks && compute && lockReady()
            ? {
                street:"river",streets:["river"],policyWindow:"policy-explicit-river-window/1",policyWindowStreets:["river"],
                source:"complete, budget-admitted river window on an exact original strategy archive; inspect node.lockReference and preview first",
                referencePolicy:{exact:"omit referencePolicy",decoded:"not a production writer",unsupported:"read only"},
                maxRounds:1000,maxPairCells:20000000,previewSeconds:900,
                paired: locks.paired(),
              }
            : null,
          ...(!lockReady()?{lockUnavailableReason:newNodeLockUnavailable}:{}),
          readerScope:scope, reportCapabilities:reports,
          fixedPolicyEquity:{...equity,method:"fixed-reached-equity-native/1",separateFromEv:true},

          rangeAnalysis:{version:"asksolver-harness/1",maxGroups:8,maxSamplesPerGroup:12,defaultValues:"strategy-only",contrast:"same-node-descriptive-not-causal"},
          units: {
            actionAmount: "cbb",
            ev: "node-display-bb",
            quality: "centred-bb",
            eq: "fraction",
            frequencies: "fraction",
            deltaPp: "percentage points",
          },
        };
      }
      case "study.list": {
        const q = parse(tool);
        return read.list(q.offset, q.limit);
      }
      case "view.current":
        parse(tool);
        if (local) {
          if (!local.focus)
            throw problem("VIEW_UNAVAILABLE", "没有已选研究节点");
          const focus = local.focus;
          const revision = local.revision;
          const verify = local.verifyEvDisplay && attemptScope(local) && local.signal;
          const metadata = local.workflowMetadata===true && !!attemptScope(local);
          const result = await evidence(focus, verify ? { signal: verify } : undefined, metadata);
          if (focus !== local.focus || revision !== local.revision)
            throw problem("VIEW_UNAVAILABLE", "当前画面已切换");
          const row=result.facts.combo;
          const displayed = metadata && row && !row.blocked && focus.combo &&
            studies.displayedReady?.(focus.studyId,result.node,focus.seat,row);
          return { focus, revision, ...result, ...(displayed?{selectedValuesDisplayed:true}:{}) };
        }
        return context.current(evidence);
      case "node.inspect": {
        const q = parse(tool);
        const { observation } = await read.inspect(q.studyId, q.path, undefined, q.includeLedger, q.includeValues, local?.signal);
        const ref = observation.lockReference;
        if (compute && ref.encoding === "raw-average-fp32" && ref.sourcePolicySha256 &&
            observation.kind === "decision" && observation.actions.length >= 2 && observation.absoluteReach > 0 &&
            cpu?.find(q.studyId) && locks?.paired())
          return { ...observation, lockReference: { ...ref, paired: "node-lock/2" } };
        return observation;
      }
      case "view.show": {
        const q = parse(tool);
        const owner = local ? "" : viewer.current();
        const sameGrant = access.capture();
        let { observation: n } = await read.inspect(q.studyId, q.path,undefined,false,false,local?.signal,q.seat);
        const study = "study-" + q.studyId;
        if(q.hand && (q.combo || (q.panel!=="strategy" && q.panel!=="lineage")))
          throw problem("INVALID_INPUT","手牌类别仅用于策略或行动线矩阵，请勿同时指定具体组合。");
        let selected: { seat?: 0 | 1; combo?: string; hand?: string } = {};
        if(q.panel==="ev" || q.panel==="report"){
          const caps=n.reportCapabilities??await reportSupport(studies,q.studyId,false);
          if(q.panel==="report"?!caps.chance:!caps.evBreakdown)
            throw problem("REPORT_UNAVAILABLE",q.panel==="report"?"此档没有逐牌报告。":"此档不支持 EV 构成，可单独查询条件 EV。");
        }
        if (q.panel === "report") {
          if (
            n.kind !== "chance" ||
            q.seat !== undefined ||
            q.combo !== undefined
          )
            throw problem(
              "REPORT_UNAVAILABLE",
              "公共牌报告需要发牌节点，请省略席位和手牌",
            );
        } else {
          if (
            n.kind !== "decision" ||
            n.actor === null ||
            !n.absoluteReach ||
            (q.panel !== "strategy" && q.seat !== undefined && q.seat !== n.actor) ||
            (q.panel === "ev" && n.board.length < 4)
          )
            throw problem(
              "REPORT_UNAVAILABLE",
              "请选择可达决策节点的行动席，EV 构成仅支持转牌与河牌",
            );
          selected = { seat: q.seat ?? n.actor };
          if (q.hand) {
            const { report } = await read.inspect(q.studyId, q.path, selected.seat,false,false,local?.signal);
            if (!report?.rows.some(r=>r.handClass===q.hand && !r.blocked && r.jointMass>0))
              throw problem("COMBO_NOT_FOUND", "此手牌类别缺少有效到达");
            selected.hand = q.hand;
          } else if (q.combo) {
            const { report } = await read.inspect(q.studyId, q.path, selected.seat,false,false,local?.signal);
            const reversed = q.combo.slice(2) + q.combo.slice(0, 2);
            const row = report?.rows.find(
              (r) => r.combo === q.combo || r.combo === reversed,
            );
            if (!row?.jointMass)
              throw problem("COMBO_NOT_FOUND", "此组合缺少有效到达");
            selected.combo = row.combo;
          }
        }
        // A typed EV presentation must name the evaluated policy, never the
        // deferred identity obtained when checking strategy and reach.
        if(((q.panel==="ev" || q.panel==="ranges") && n.valueStatus==="stored-deferred") ||
          (q.panel==="ev" && n.valueStatus==="deferred" && attemptScope(local))) {
          local?.guardRead?.();
          n=(await read.inspect(q.studyId,q.path,undefined,false,true,local?.signal,selected.seat)).observation;
          local?.guardRead?.();
        }
        const initialPath = await studies.researchIndices(q.studyId, q.path);
        if (!allowed() || (!local && !access.enabled()))
          throw problem("INFORMATION_RESTRICTED", "演示授权已关闭");
        const comparison = async () => {
          const { referenceStudyId, referenceRoot } = n.source;
          const actor = n.actor;
          if (
            !referenceStudyId ||
            !referenceRoot ||
            q.path.length !== 0 ||
            q.panel !== "strategy" ||
            actor === null || actor !== selected.seat || n.valueStatus==="deferred"
          )
            return;
          try {
            const { before, after } = await read.compare(
              referenceStudyId,
              referenceRoot,
              q.studyId,
              q.path,
              "direct-derivation", true, local?.signal,
            );
            const beforeEv = before.ev[actor],
              afterEv = after.ev[actor];
            if (
              before.frequencies &&
              after.frequencies &&
              beforeEv !== null &&
              afterEv !== null
            )
              return {
                actions: n.actions,
                before: before.frequencies,
                after: after.frequencies,
                seat: actor,
                beforeEv,
                afterEv,
              };
          } catch (e) {
            if (
              !(
                e instanceof Error &&
                "code" in e &&
                (e.code === "STUDY_NOT_FOUND" || e.code === "INCOMPARABLE")
              )
            )
              throw e;
          }
        };
        const diff = await comparison();
        // Chance reports have no acting seat. Legacy/manual displays do not
        // have an authenticated attempt; neither can claim a typed ACK.
        let proofTarget:z.infer<typeof presentationTarget>|undefined;
        if(local?.authorizationScopeSha256&&local.guardRead&&local.signal&&q.panel!=="report"){
          const i=n.harnessIdentity;
          if(!i)throw problem("EVIDENCE_MISMATCH","The archive cannot prove an authenticated display identity.");
          const parsed=presentationTarget.safeParse({identity:i,panel:q.panel,...(selected.hand?{hand:selected.hand}:{}),...(selected.combo?{combo:selected.combo}:{})});
          if(!parsed.success||i.kind!=="decision"||i.studyId!==q.studyId||
            JSON.stringify(i.path)!==JSON.stringify(q.path)||i.seat!==selected.seat||(q.panel==="ev"&&i.actor!==selected.seat))
            throw problem("EVIDENCE_MISMATCH","The display target is not the authenticated decision.");
          proofTarget=parsed.data;
        }
        const target = {
          study,
          initialPath,
          panel: q.panel,
          ...selected,
          comparison: diff,
          ...(proofTarget?{proofTarget}:{}),
        };
        // The same presentation window can rejoin after a revoke and regrant.
        if (!local && !sameGrant())
          throw problem("INFORMATION_RESTRICTED", "演示授权已更改");
        const shown = local
          ? await local.show(target, q.path)
          : await viewer.show(owner, target);
        return {
          ...shown,
          referenceComparison: !!diff,
          evidence: { ...n.evidence, ...selected },
          board: n.board,
          actions: n.actions,
        };
      }
      case "range.preview":
        return rangePreview(parse(tool));
      case "node.locate":
      case "chance.report":
      case "combo.contributions": {
        const q = parse(tool);
        let { observation: node, report } = await read.inspect(q.studyId, q.path,
          "combo" in q?q.seat:undefined,false,false,local?.signal);
        const path = await studies.researchIndices(q.studyId, q.path);
        const key = "study-" + q.studyId;
        if (tool === "node.locate")
          return {
            evidence: node.evidence,
            board: node.board,
            actions: node.actions,
            route:
              "/solver/real?offlineProfile=solutions&offlineStudy=" +
              key +
              (path ? "&offlinePath=" + path : ""),
          };
        const caps=node.reportCapabilities??await reportSupport(studies,q.studyId,false);
        if("combo" in q && !caps.contributions)
          throw problem("REPORT_UNAVAILABLE","该档案不支持 EV 构成。");
        if("combo" in q&&node.valueStatus==="stored-deferred")
          ({observation:node,report}=await read.inspect(q.studyId,q.path,q.seat,false,true,local?.signal));
        if ("combo" in q) {
          requireDecision(node,q.seat);
          const row = report?.rows.find(
            (r) =>
              r.combo === q.combo ||
              r.combo === q.combo.slice(2) + q.combo.slice(0, 2),
          );
          if (!row?.jointMass)
            throw problem("COMBO_NOT_FOUND", "此组合缺少有效到达");
          local?.guardRead?.();
          const result = await studies.report(
            key,
            path,
            "contributions",
            q.seat,
            row.combo,
            local?.signal,
          );
          local?.guardRead?.();
          return { node, seat:q.seat,combo:row.combo,jointMass:row.jointMass,strategy:row.strategy,
            actionEv:row.actionEv,ev:row.ev,eq:row.eq,result:checkedSheet(node,path,q.seat,row,result) };
        }
        if (node.kind !== "chance")
          throw problem("REPORT_UNAVAILABLE", "请先走到发牌节点");
        if(!caps.chance) {
          if(node.valueMethod!=="fixed-policy-only-not-re-solved"||typeof studies.view!=="function")
            throw problem("REPORT_UNAVAILABLE","此档没有公共牌报告。");
          return {node,result:await physicalDeals(studies,key,path,node,local?.signal)};
        }
        const result=await studies.report(key,path,"chance",null,null,local?.signal);
        if(result.key!==key||result.path!==path||!("cards" in result))
          throw problem("EVIDENCE_MISMATCH","报告与当前档案或路径不符。");
        return {node,result};
      }
      case "action.response": {
        const q=parse(tool),focus=local?.focus,revision=local?.revision;
        const guard=()=>{
          if(!allowed())throw problem("INFORMATION_RESTRICTED","Action-response access revoked.");
          local?.guardRead?.();
          if(local&&(!focus||local.focus!==focus||local.revision!==revision||focus.studyId!==q.studyId||JSON.stringify(focus.path)!==JSON.stringify(q.path)))throw problem("INFORMATION_RESTRICTED","Action response must use the authenticated current parent position.");
        };
        guard();return actionResponse(q,read.inspect,guard,local?.signal,local?.admitRead,
          local?.removalProof===true && !!attemptScope(local));
      }
      case "range.equity": {
        const q=parse(tool),focus=local?.focus,revision=local?.revision;
        const guard=()=>{
          if(!allowed()) throw problem("INFORMATION_RESTRICTED","Equity access revoked.");
          local?.guardRead?.();
          const compare = local?.compareSeatRanges && q.target.kind==="range" && attemptScope(local);
          if(local&&(!focus||local.focus!==focus||local.revision!==revision||focus.studyId!==q.studyId||
            (focus.seat!==q.seat&&!compare)||JSON.stringify(focus.path)!==JSON.stringify(q.path)))
            throw problem("INFORMATION_RESTRICTED","Equity must use the authenticated current node and seat.");
        };
        guard();return equityEvidence(q,studies,read.inspect,guard,local?.signal);
      }
      case "range.lineage": {
        const query=parse(tool);
        const equityReady=query.includeValues===true; // per-prefix reader capability is checked after authenticated strategy mount
        return rangeLineage(
          query, read.inspect,
          () => {
            if (!allowed()) throw problem("INFORMATION_RESTRICTED", "研究权限已关闭");
            local?.guardRead?.();
          },
          Date.now, local?.admitRead, local?.signal,
          equityReady?(base,target,signal,guard)=>readReachedEquity(studies,base,target,signal,guard):undefined,
        );
      }
      case "range.analyze":
      case "range.contrast": {
        const guard=()=>{
          if(!allowed())throw problem("INFORMATION_RESTRICTED","Range access revoked.");
          local?.guardRead?.();
        };
        const q=parse(tool);
        guard();
        const scope=attemptScope(local);
        let snapshot:RangeSnapshot;
        if(!scope||!local){
          if(local){attemptCaches.get(local)?.cache.clear();attemptCaches.delete(local);}
          snapshot=await readRangeSnapshot(q,read.inspect,guard,local?.signal);
        }
        else {
          // Catalog quality is mutable even while an archive manifest is immutable.
          const qualityRevision=()=>hash({studyId:q.studyId,assessment:cpu?.catalog.assessment(q.studyId)??null});
          const revision=qualityRevision();
          const authorize=()=>{
            guard();
            if(attemptScope(local)!==scope)throw problem("INFORMATION_RESTRICTED","Range authorization scope changed.");
          };
          let loaded=false,revalidated=false;
          const cached=await attemptCache(local,scope).read({
            authorizationScopeSha256:scope,studyId:q.studyId,path:q.path,seat:q.seat,includeValues:q.includeValues===true,
            classificationVersion:rangeClassificationVersion,qualityRevisionSha256:revision,
          },{
            authorize,signal:local.signal,
            load:async()=>{
              authorize();
              // First semantic read is reserved by the embedded runtime; a miss
              // after a real node revalidation needs additional read admission.
              if(revalidated&&!local.admitRead?.())throw problem("RESOURCE_LIMIT","Range reread exceeds the attempt budget.");
              loaded=true;
              const value=await readRangeSnapshot(q,read.inspect,guard,local.signal);
              const {complete}=validateRangeSnapshot(value,guard);
              return {value,identity:value.identity,complete};
            },
            revalidate:async(key)=>{
              authorize();
              // Never re-evaluate lazy metrics to check a cache hit. Without a
              // separate authenticated evaluator witness this mode is uncached.
              if(key.identity.valueAvailability==="fixed-policy-ready"||qualityRevision()!==revision)return false;
              // A fresh cache candidate's recheck is additional to the initial read.
              if(loaded&&!local.admitRead?.())return false;
              revalidated=true;
              const {observation}=await read.inspect(q.studyId,q.path,undefined,false,false,local.signal,q.seat);
              authorize();
              if(observation.harnessIdentity?.valueAvailability==="stored-deferred"&&key.identity.valueAvailability==="archived-ready")
                return false; // obtain the explicitly requested archived metrics again, not a false identity mismatch
              if(!observation.harnessIdentity||hash(observation.harnessIdentity)!==hash(key.identity))
                throw problem("EVIDENCE_MISMATCH","Range archive identity changed before reuse.");
              return qualityRevision()===revision;
            },
          });
          // Cache data are frozen. The proof belongs to the current request,
          // so only clone the wrapper, never mutate its immutable raw rows.
          snapshot=cached.reused?{...cached.value,cache:"verified-reuse",reads:0}:cached.value;
        }
        const result=tool==="range.analyze"?analyzeRange(operations["range.analyze"].parse(q),snapshot,guard):contrastRange(operations["range.contrast"].parse(q),snapshot,guard);
        guard();return result;
      }
      case "range.report":
      case "combo.inspect": {
        const q = parse(tool);
        if("includeContributions" in q&&q.includeContributions&&q.hand)
          throw problem("INVALID_INPUT","范围贡献针对整个行动范围，不能与牌类筛选合用。");
        const { observation: node, report } = await read.inspect(
          q.studyId,
          q.path,
          q.seat,
          false, q.includeValues, local?.signal,
        );
        if (!report) throw problem("REPORT_UNAVAILABLE", "无法读取该范围");
        if ("combo" in q) {
          const rev = q.combo.slice(2) + q.combo.slice(0, 2);
          const row = report.rows.find(
            (r) => r.combo === q.combo || r.combo === rev,
          );
          if (!row) throw problem("COMBO_NOT_FOUND", "该范围没有此组合");
          const focus=local?.focus;
          const visible=local?.displayedEvOnly && q.includeValues===false && focus?.combo &&
            focus.studyId===q.studyId && q.seat===focus.seat && hash(focus.path)===hash(q.path) &&
            (focus.combo===q.combo || focus.combo===rev) && node.actor===q.seat
              ? studies.displayedEv?.(q.studyId,q.path,q.seat,q.combo) : undefined;
          return {
            node,
            seat: q.seat,
            ...row,
            ...(visible?{displayedActions:visible}:{}),
            cardFacts: comboCardFacts(node, q.seat, row, node.valueStatus),
            comboMetricFacts: comboMetricsEvidence(node, q.seat, row, node.lockReference.encoding),
            evidence: { ...node.evidence, combo: row.combo },
          };
        }
        let contributions;
        if(q.includeContributions){
          requireDecision(node,q.seat);
          const caps=node.reportCapabilities??await reportSupport(studies,q.studyId,false);
          if(!caps.contributions)throw problem("REPORT_UNAVAILABLE","该档案不支持 EV 构成。");
          const path=await studies.researchIndices(q.studyId,q.path);
          local?.guardRead?.();
          const raw=await studies.report("study-"+q.studyId,path,"range-contributions",q.seat,null,local?.signal);
          local?.guardRead?.();
          contributions=checkedSheet(node,path,q.seat,undefined,raw);
        }
        return {
          node,
          seat: q.seat,
          ...(contributions?{contributions}:{}),
          jointMass: report.jointMass,
          classes: report.classes,
          ...(q.hand ? { handCardFacts: classCardFacts(node, q.seat, q.hand, report.rows, node.valueStatus) } : {}),
        };
      }
      case "node.compare": {
        const q = parse(tool);
        return read.compare(q.studyId, q.path, q.otherStudyId, q.otherPath, q.requireRelation,q.includeValues,local?.signal);
      }
    }
    if (recoveryFailed)
      throw problem(
        "RECOVERY_FAILED",
        "实验记录无法恢复，已暂停计算。请保留原记录并检查磁盘或备份。",
      );
    if ((tool === "constraint.preview" || tool === "experiment.submit")&&!lockReady())
      throw problem("LOCK_UNAVAILABLE",newNodeLockUnavailable);
    if (!locks) throw problem("SOLVE_UNAVAILABLE", "未安装或未就绪的 CPU 求解器");
    switch (tool) {
      case "constraint.preview":
        return locks.preview(parse(tool), signal ?? local?.signal);
      case "experiment.submit":
        return locks.submit(parse(tool));
      case "solve.preview":
        return locks.solvePreview(parse(tool));
      case "solve.submit":
        return locks.submit(parse(tool));
      case "job.get": {
        const job = locks.jobs.get(parse(tool).jobId);
        if (job.plan && job.status === "running")
          return { ...job, progress: cpu?.researchProgress(job.jobId) };
        return job;
      }
      case "job.cancel":
        return locks.jobs.cancel(parse(tool).jobId);
      case "job.list":
        parse(tool);
        return locks.jobs.list();
    }
  }
  async function call(
    tool: string,
    raw: unknown,
    compute: boolean,
    local?: LocalView,
    signal?: AbortSignal,
  ): Promise<ResearchReply> {
    try {
      const data = await invoke(tool as ResearchOperation, raw, compute, local, signal);
      if (!allowed())
        throw problem("INFORMATION_RESTRICTED", "当前不可使用研究服务");
      bindEvidence(tool as ResearchOperation, raw, data);
      return { ok: true, data };
    } catch (e) {
      const failure = readerFailure(e);
      if (failure) return failure;
      if (
        e instanceof Error &&
        "code" in e &&
        typeof e.code === "string" &&
        /^(?:KNOWLEDGE_UNAVAILABLE|EVIDENCE_MISMATCH|VIEW_UNAVAILABLE|UNKNOWN_TOOL|INFORMATION_RESTRICTED|INVALID_INPUT|STUDY_NOT_FOUND|INCOMPARABLE|REPORT_UNAVAILABLE|COMBO_NOT_FOUND|SOLVE_UNAVAILABLE|POLICY_STORAGE_REQUIRED|LOCK_UNAVAILABLE|REFERENCE_REQUIRED|WORKER_ERROR|LOCK_INVALID|RESOURCE_LIMIT|BUSY|WINDOW_MISMATCH|STALE_PREVIEW|JOB_NOT_FOUND|JOB_CLOSED|IDEMPOTENCY_CONFLICT|RECOVERY_FAILED|UNKNOWN_BOARD|INVALID_PATH|OFFLINE_ARCHIVE_INVALID|POLICY_ARCHIVE_NOT_ENABLED)$/.test(
          e.code,
        ) &&
        !/[A-Za-z]:[\\/]/.test(e.message)
      )
        return { ok: false, code: e.code, message: e.message, ...publicLockDetail(e) };
      return {
        ok: false,
        code: "RESEARCH_FAILED",
        message: "无法读取该研究或执行操作，请核对档案、路径及运行状态",
      };
    }
  }
  const agent = embeddedAgent(call, allowed, undefined, resolveProfile, traceFactory, knowledgeFile ? dirname(knowledgeFile) : undefined);
  return {
    access,
    context,
    viewer,
    call,
    agent,
    tutor: tutor(evidence, allowed, fetch, (name, input) =>
      call(name, input, false),
    ),
    async close() {
      agent.close();
      knowledge.close();
      viewer.reset();
      context.reset();
      access.close();
      await locks?.close();
    },
  };
}
