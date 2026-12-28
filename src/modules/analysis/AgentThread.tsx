import {CoachIndex,PastReadings} from "./CoachRecall";
import type { CoachReading } from "./coach-steps";
import { StepFacts } from "./CoachReadouts";
import { CoachSourcePane, type LocalMaterial } from "./CoachSourcePane";
import type { TeachingTarget } from "./coach-source";
import type { SourceIntent } from "./coach-source-context";
import "./coach-panels.css";
import { CoachDrill, hasDrills } from "./CoachDrill";
import { CoachSensitivity } from "./CoachSensitivity";
import { CoachResponseSheet } from "./CoachResponseSheet";
import { CoachAdjustment } from "./CoachAdjustment";
import type {LineNote} from "../../../contracts/research-study-note";
import type {CoachTask} from "./coach-paired";
import {jobState,locate} from "./agent-client";
import type { ApprovalScope } from "./coach-authorization";
import { AgentServiceNotice } from "./AgentServiceNotice";
import { uiReasoningLabel as reasoningLabel } from "./ui-reasoning-label";
import { aiUi } from "../../i18n/ai-messages";
import { focusReasons, type FocusIssue } from "./node-availability";
import { useProductLocale } from "../../i18n/product-locale";
import { Answer } from "./AgentAnswer";
import { CardPicker, CardText, describeSelection } from "./AgentCards";
import { AgentTrace } from "./AgentTrace";
import { AgentResult, localTranscript } from "./AgentResult";
import { AgentActivity } from "./AgentActivity";
import { TurnOrigin } from "./TurnOrigin";
import { AgentLatency } from "./AgentLatency";
import { AgentComposer } from "./AgentComposer";
import { PromptSuggestions } from "./PromptSuggestions";
import {
  suggestedPrompts,
  suggestionScope,
  visibleSuggestions,
  type SuggestionFacts,
} from "./prompt-suggestions";
import type { CardSelection } from "../../../contracts/research-agent";
import { replan } from "./agent-client";
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { AgentConfig } from "../../../contracts/research-agent";
import {
  reasoningChoices,
  type ReasoningEffort,
  requiresExplicitOpenAITransport,
} from "../../../contracts/provider-reasoning";
import {
  askAgent,
  AgentResponseError,
  confirmAgent,
  rejectAgent,
  revokeAgentAccess,
  recoverableAgent, recoverableConversations, cancelAgentAttempt,
  type Display,
} from "./agent-client";
import { AgentProposal, JobProgress } from "./AgentProposal";
import type { Conversation } from "../../../contracts/research-notebook";
import {currentOnly,type ResearchGrant} from "../../../contracts/research-grant";
import {CoachAccess} from "./CoachAccess";
import { AgentNotebook, useAgentNotebook } from "./AgentNotebook";
import { notebookScope } from "./notebook-client";
import { canRecover, sameFocus, type RecoverableTurn } from "./agent-recovery";
import { matchesProofFocus } from "./presentation";
import { confirmedCoachEvidence } from "../../../contracts/research-coach";
import {archiveReadings} from "./coach-archive";
import { history, restore, savedTurns, type Turn } from "./agent-history";
import type { Focus } from "./research-focus";

const getProviders = () => ({
  openai: "OpenAI",
  deepseek: "DeepSeek",
  compatible: aiUi("自定义模型"),
});
function release(id: string) {
  void rejectAgent(id).catch(() =>
    console.warn(aiUi("无法释放本机预览，将等待方案过期。")),
  );
}

const getPrompts = () => [
  [
    aiUi("解读当前节点"),
    aiUi(
      "请根据当前节点和已确认手牌，展示策略、动作 EV 和判断依据。没有指定手牌时先解释范围。",
    ),
  ],
  [
    aiUi("对比具体组合"),
    aiUi(
      "请先让我确认要比较的两手牌，再分别查询同一位置、同一节点的频率、权益和 EV。",
    ),
  ],
  [
    aiUi("范围矩阵"),
    aiUi("请读取当前节点查看席的到达范围，展示并分析牌类分布。"),
  ],
  [
    aiUi("公共牌报告"),
    aiUi("请定位本条行动线的发牌节点，展示公共牌报告并说明转牌或河牌的影响。"),
  ],
  [
    aiUi("EV 构成"),
    aiUi("请调出并解释当前组合的 EV 构成，区分各类终局的贡献。"),
  ],
  [
    aiUi("智能建树"),
    aiUi(
      "请为这手牌规划标准行动树。先核对位置、翻前行动、双方范围、底池、有效后手和预算，再预检方案。",
    ),
  ],
  [
    aiUi("河牌锁定"),
    aiUi(
      "请帮我规划一次河牌 Node Lock，先确认目标行动与偏差，展示成本后等待确认。",
    ),
  ],
  [aiUi("查询作业"), aiUi("请列出最近的求解任务和可用结果。")],
];
type Props = {
  teaching?:TeachingTarget;
  settings: () => void;
  sharing: boolean;
  toggle: () => void;
  issue: FocusIssue;
  notice: string;
  cards?: string[];
  suggestionFacts?: SuggestionFacts;
  destination: string;
  active: boolean;
  focus: Focus | null;
  board: string;
  line: string;
  panel: string;
  config: AgentConfig;
  display: Display;
  children: ReactNode;
  setConfirming: (value: boolean) => void;
};

export function AgentThread({
  teaching,
  settings,
  sharing,
  toggle,
  issue,
  notice,
  cards,
  suggestionFacts,
  destination,
  active,
  focus,
  board,
  line,
  panel,
  config,
  display,
  children,
  setConfirming,
}: Props) {
  const { t, locale } = useProductLocale();
  const coachText=(zh:string,en:string)=>locale==="en"?en:zh;
  const providers = getProviders(),
    prompts = getPrompts();
  const [drills,showDrills]=useState(false);
  const [trainingGoal,setTrainingGoal]=useState<string>();
  const [material,setMaterial]=useState<LocalMaterial>();
  const [study,editStudy]=useState<{anchor:Focus;goal:string;initial?:LineNote}>();
  const [sourceFailure,setSourceFailure]=useState("");
  const [openingSource,setOpeningSource]=useState(false);
  const locating=useRef<AbortController|null>(null);
  const offered=useRef<TeachingTarget|undefined>(undefined);
  function reviewSource(intent:SourceIntent,question=""){
    dismiss();
    pick(false);
    openTools(false);
    manage(false);
    showDrills(false);
    setMaterial({intent,draft:question});
  }
  const [picking, pick] = useState(false);
  const [attachment, attach] = useState<CardSelection>();
  const [tools, openTools] = useState(false);
  const [revising, revise] = useState(false);
  const [draft, setDraft] = useState("");
  const [composing, setComposing] = useState(false);
  const [dismissedSuggestions, dismissSuggestions] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [recoverable,setRecoverable]=useState<RecoverableTurn[]>([]);
  const [continuing,setContinuing]=useState<string>();
  const [discovered,setDiscovered]=useState<RecoverableTurn[]>([]);
  const [discoveryStatus,setDiscoveryStatus]=useState("");
  const discoverySequence=useRef(0);
  const attemptRef=useRef<import("../../../contracts/research-harness").TurnAttempt|undefined>(undefined);
  const [nodeOnly, showNode] = useState(false);
  const scope = notebookScope(config);
  const notebook = useAgentNotebook(scope, active);
  const { book, error: storageError, saving } = notebook;
  const [chatId, setChatId] = useState<string | null>(() =>
    crypto.randomUUID(),
  );
  const [managing, manage] = useState(false);
  useLayoutEffect(()=>{
    if(!active)showDrills(false);
    if(!managing)setTrainingGoal(undefined);
  },[active,managing]);
  const [temporaryId, nextTemporaryId] = useState(() => crypto.randomUUID());
  const [reasoningOverrides, setReasoningOverrides] = useState(
    () => new Map<string, ReasoningEffort>(),
  );
  const selected = book?.chats.find((c) => c.id === chatId);
  const temporary = chatId === null;
  const [accessOpen, showAccess] = useState(false);
  const [accessPending, changingAccess] = useState(false);
  const [accessError, setAccessError] = useState("");
  const [sessionGrant, setSessionGrant] = useState<ResearchGrant>();
  const remembered = !temporary && !!book?.grant;
  const grant = sessionGrant ?? (remembered ? book.grant : undefined) ?? currentOnly;
  const chatOnly = grant.read==="dialogue";
  const modelFocus = chatOnly ? null : focus;
  const accessLabel = chatOnly ? coachText("普通对话","Chat only") : grant.read==="library"
    ? coachText("研究库","Library") : coachText("当前研究","This study");
  const memory = !temporary && book?.useMemory ? book.memory : "";
  const limit =
    selected && selected.turns.length >= 300
      ? aiUi("已达 300 轮，请新建会话")
      : !selected && book && book.chats.length >= 80
        ? aiUi("已达 80 个会话")
        : "";
  const status = temporary
    ? aiUi("临时会话 · 不保存")
    : !scope
      ? aiUi("接口地址无效")
      : storageError
        ? aiUi("未保存 · 查看会话错误")
        : !book
          ? aiUi("读取会话中…")
          : saving
            ? aiUi("正在保存…")
            : limit ||
              (selected?.title ?? aiUi("新会话")) +
                " · " +
                (selected ? aiUi("已保存") : aiUi("自动保存"));
  const persist = useEffectEvent(() => {
    if (chatId && book && !storageError)
      notebook.record(chatId, savedTurns(turns));
  });
  useEffect(() => {
    persist();
  }, [turns]);
  const sequence = useRef(0);
  const clientClock = useRef<{
    id: number;
    start: number;
    firstDraftCommittedMs?: number;
  } | null>(null);
  const pending = useRef<AbortController | null>(null);
  const liveView = useRef<{
    id: number;
    expected: Focus | null;
    bound: boolean;
    navigating: boolean;
    navigation: AbortController;
  } | null>(null);
  const preview = useRef<{id:string;scope:ApprovalScope} | null>(null);
  const submitting = useRef(false);
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const latest = turns.at(-1);
  const waiting = !!latest && !latest.error && !latest.outcome;
  const busy = openingSource || revising || waiting || latest?.decision?.type === "submitting";
  const { provider, model, key } = config;
  const offerTeaching=useEffectEvent((target:TeachingTarget)=>reviewSource({kind:"practice",...target}));
  useEffect(()=>{
    if(!teaching)offered.current=undefined;
    if(teaching&&active&&!busy&&offered.current!==teaching){
      offered.current=teaching;
      offerTeaching(teaching);
    }
  },[teaching,active,busy]);
  const reasoningKey = JSON.stringify([
    chatId ?? temporaryId,
    config.profileId ?? null,
    provider,
    model.trim(),
  ]);
  const savedOverride = reasoningOverrides.get(reasoningKey);
  const override =
    savedOverride !== undefined &&
    reasoningChoices(config).includes(savedOverride)
      ? savedOverride
      : undefined;
  const effectiveConfig: AgentConfig = {
    ...config, grant, ...(override === undefined ? {} : {reasoning:override}),
  };
  const transportRequired = requiresExplicitOpenAITransport(effectiveConfig);
  function chooseReasoning(value?: ReasoningEffort) {
    if (
      busy ||
      pending.current ||
      submitting.current ||
      (value !== undefined && !reasoningChoices(config).includes(value))
    )
      return;
    setReasoningOverrides((previous) => {
      const next = new Map(previous);
      next.delete(reasoningKey);
      if (value !== undefined) next.set(reasoningKey, value);
      if (next.size > 160) next.delete(next.keys().next().value!);
      return next;
    });
  }
  const refreshRecovery=useEffectEvent(async (conversation:string)=>{
    const c={...effectiveConfig,model:model.trim(),key:key.trim(),endpoint:config.endpoint?.trim()};
    try{return await recoverableAgent(conversation,c);}catch{return [];}
  });
  useEffect(()=>{
    setRecoverable([]);
    if(!active||!chatId||!selected&&!latest?.attempt||busy||accessPending||accessError)return;
    let valid=true; void refreshRecovery(chatId).then(rows=>{if(valid)setRecoverable(rows);});
    return ()=>{valid=false;};
  },[active,chatId,selected?.id,reasoningKey,override,scope,config.key,config.researchBudget,config.maxOutputTokens,config.maxModelRequests,config.maxToolRounds,config.compatibleStream,grant.read,grant.revision,grant.plans,accessPending,busy,latest?.attempt?.state]);
  useEffect(()=>{discoverySequence.current++;setDiscovered([]);setDiscoveryStatus("");},[scope,reasoningKey,override,config.key,config.researchBudget,config.maxOutputTokens,config.maxModelRequests,config.maxToolRounds,config.compatibleStream,grant.read,grant.revision,grant.plans,managing]);
  async function discoverRecovery(){
    const n=++discoverySequence.current;setDiscovered([]);setDiscoveryStatus(coachText("正在查找…","Finding unfinished analyses…"));
    try{
      const rows=await recoverableConversations({...effectiveConfig,model:model.trim(),key:key.trim(),endpoint:config.endpoint?.trim()});
      if(n!==discoverySequence.current)return;
      setDiscovered(rows.filter(r=>!book?.chats.some(c=>c.id===r.attempt.conversation)));
      setDiscoveryStatus(rows.some(r=>!book?.chats.some(c=>c.id===r.attempt.conversation))?"":coachText("没有未列出的待续问题。","No unlisted unfinished analyses."));
    } catch{if(n===discoverySequence.current)setDiscoveryStatus(coachText("无法查找待续问题；请检查研究助手连接。","Could not find unfinished analyses; check the assistant connection."));}
  }
  function openDiscovered(row:RecoverableTurn){
    if(!book||storageError||busy||book.chats.length>=80)return;
    const id=row.attempt.conversation;
    const chat=book.chats.find(c=>c.id===id)??{id,title:row.question.slice(0,60),turns:[],updated:Date.now()};
    notebook.change(data=>data.chats.some(c=>c.id===id)?data:{...data,chats:[chat,...data.chats]});
    select(chat);
  }
  const readingNode=!chatOnly&&!material&&issue==="loading";
  const ready =
    !!destination && !openingSource && !readingNode &&
    !transportRequired && !accessPending && !accessError &&
    (temporary || (!!book && !storageError && !limit));
  const snapshot = focus
    ? [
        board || focus.studyId.slice(0, 8),
        focus.seat === 0 ? "OOP" : "IP",
        panel,
        focus.combo ?? focus.hand,
      ]
        .filter(Boolean)
        .join(" · ")
    : aiUi("未选择节点");
  const location = focus
    ? [
        line ||
          (focus.path.length ? JSON.stringify(focus.path) : aiUi("根节点")),
        focus.studyId,
      ].join(" · ")
    : "";
  const factsVisible = !material && !!modelFocus && (!latest || nodeOnly);
  const suggestionKey = JSON.stringify([
    chatId ?? temporaryId,
    focus,
    attachment,
    latest?.id,
    !!latest?.outcome,
    !!suggestionFacts,
  ]);
  const candidates =
    !material &&
    !busy &&
    !managing &&
    !picking && !accessOpen && !chatOnly &&
    !tools &&
    !composing &&
    (!latest || (!!latest.outcome && !latest.outcome.proposal)) &&
    dismissedSuggestions !== suggestionKey
      ? visibleSuggestions(
          suggestedPrompts({
            locale,
            focus,
            facts: suggestionFacts,
            attachment,
            previous: latest?.outcome
              ? {
                  question: latest.question,
                  scope: latest.suggestionScope,
                  outcome: latest.outcome,
                }
              : undefined,
          }),
          draft,
        )
      : [];
  const starterInScreen = !focus && !latest && !attachment;
  function dismissPromptSuggestions() {
    dismissSuggestions(suggestionKey);
    input.current?.focus();
  }
  function fillSuggestion(prompt: string) {
    if (
      pending.current ||
      composing ||
      (draft.trim() && !prompt.startsWith(draft))
    )
      return;
    edit(prompt);
  }
  const suggestionChips = (
    <PromptSuggestions
      items={candidates}
      mode={draft.trim() ? "prefix" : latest ? "followup" : "starter"}
      fill={fillSuggestion}
      dismiss={dismissPromptSuggestions}
    />
  );

  useLayoutEffect(
    () => () => {
      liveView.current?.navigation.abort();
      locating.current?.abort();
      pending.current?.abort();
      if (preview.current) release(preview.current.id);
    },
    [],
  );
  // Stop only navigation and live previews. Explicit Stop and revocation
  // still cancel the entire request, including its pending server attempt.
  useLayoutEffect(() => {
    if(preview.current && !sameFocus(preview.current.scope.focus,focus))dismiss();
    const live = liveView.current;
    if (live?.bound && !live.navigating && !sameFocus(live.expected, focus))
      detachView(live);
  }, [focus, latest?.id]);
  // DOM commit, not a GPU paint timer. A hidden/reset panel is not a visible draft.
  useLayoutEffect(() => {
    const clock = clientClock.current;
    if (
      !active ||
      managing ||
      factsVisible ||
      !latest ||
      clock?.id !== latest.id
    )
      return;
    const elapsed = () =>
      Math.max(0, Math.round(performance.now() - clock.start));
    if (
      latest.draft &&
      !latest.outcome &&
      log.current?.querySelector("[data-agent-draft]")?.getClientRects().length
    )
      clock.firstDraftCommittedMs ??= elapsed();
    const client = latest.outcome?.trace?.latency?.client;
    if (client && client.finalCommittedMs === undefined) {
      const finalCommittedMs = elapsed();
      const firstDraftCommittedMs = clock.firstDraftCommittedMs;
      setTurns((items) =>
        items.map((t) =>
          t.id === latest.id && t.outcome?.trace?.latency
            ? {
                ...t,
                outcome: {
                  ...t.outcome,
                  trace: {
                    ...t.outcome.trace,
                    latency: {
                      ...t.outcome.trace.latency,
                      client: {
                        ...client,
                        ...(firstDraftCommittedMs !== undefined
                          ? { firstDraftCommittedMs }
                          : {}),
                        finalCommittedMs,
                      },
                    },
                  },
                },
              }
            : t,
        ),
      );
    }
  }, [active, managing, factsVisible, latest]);
  useLayoutEffect(() => {
    const list = log.current;
    if (!active || managing || !list || !latest || factsVisible) return;
    const last = list.lastElementChild;
    if (!last) return;
    if (latest.decision || (!latest.outcome && !latest.error))
      list.scrollTop = list.scrollHeight;
    else
      list.scrollTop +=
        last.getBoundingClientRect().top -
        list.getBoundingClientRect().top -
        10;
  }, [
    active,
    managing,
    latest?.id,
    latest?.outcome,
    latest?.error,
    factsVisible,
    latest?.decision?.type === "job"
      ? latest.decision.task.status
      : latest?.decision?.type,
  ]);

  function detachView(live: {id:number;navigation:AbortController}) {
    if (live.navigation.signal.aborted) return;
    live.navigation.abort();
    patch(live.id,{detached:true,draft:undefined});
  }
  function patch(id: number, update: Partial<Turn>) {
    setTurns((items) =>
      items.map((turn) => (turn.id === id ? { ...turn, ...update } : turn)),
    );
  }
  function dismiss() {
    if (!preview.current || !latest) return;
    release(preview.current.id);
    preview.current = null;
    patch(latest.id, {
      decision: { type: "closed", text: aiUi("已放弃方案") },
    });
  }
  async function updateAccess(next:ResearchGrant, keep:boolean) {
    if(accessPending||submitting.current||revising)return;
    const changed = grant.read!==next.read || grant.plans!==next.plans || !!accessError;
    const updated:ResearchGrant=changed ? {...next,revision:crypto.randomUUID()} : grant;
    if(changed){
      changingAccess(true);
      locating.current?.abort();setOpeningSource(false);
      void stop();
      dismiss();
      setRecoverable([]); setDiscovered([]); setContinuing(undefined);
    }
    setSessionGrant(updated);
    if(!temporary&&(keep||remembered))notebook.change(n=>({...n,grant:keep?updated:undefined}));
    if(!changed)return;
    try{
      await revokeAgentAccess(chatId??temporaryId);
      setAccessError("");
    }catch{
      setAccessError(coachText("旧权限撤回未确认。发送已暂停，请重新选择权限。","Revocation not confirmed. Select access again to resume sending."));
    }finally{changingAccess(false);}
  }
  // A preview is specific to the account, model and conversation that requested it.
  useLayoutEffect(()=>{
    if(liveView.current)void stop();
    dismiss();
  },[scope,provider,model,config.key,config.profileId,config.compatibleStream]);
  function select(chat?: Conversation | null) {
    setSessionGrant(undefined);
    showAccess(false);
    setAccessError("");
    locating.current?.abort();setOpeningSource(false);setSourceFailure("");editStudy(undefined);
    setMaterial(undefined);
    dismiss();
    attach(undefined);
    openTools(false);
    if (chat === null) nextTemporaryId(crypto.randomUUID());
    setChatId(chat === null ? null : (chat?.id ?? crypto.randomUUID()));
    setRecoverable([]); setContinuing(undefined); attemptRef.current=undefined;
    setTurns(chat?.turns.map((t) => restore(t, ++sequence.current)) ?? []);
    setDraft("");
    showNode(false);
    manage(false);
  }
  async function approve(decoded: boolean) {
    const proposal = latest?.outcome?.proposal;
    const ticket = preview.current;
    if (
      !latest ||
      !proposal ||
      ticket?.id !== proposal.id ||
      pending.current ||
      submitting.current
    )
      return;
    if (proposal.decoded && !decoded) return;
    if (Date.now() >= proposal.expires || !sameFocus(ticket.scope.focus,display.current())) {
      dismiss();
      return;
    }
    preview.current = null;
    submitting.current = true;
    setConfirming(true);
    patch(latest.id, { decision: { type: "submitting" } });
    try {
      const task = await confirmAgent(proposal.id, decoded,ticket.scope);
      patch(latest.id, { decision: { type: "job", task } });
    } catch (e) {
      patch(latest.id, {
        decision: {
          type: "closed",
          text:
            (e instanceof Error ? e.message : aiUi("未收到提交结果。")) +
            " " +
            aiUi("请先查询作业，避免重复提交。"),
        },
      });
    } finally {
      submitting.current = false;
      setConfirming(false);
    }
  }
  function lastAttempt(){return attemptRef.current;}
  async function send(
    question: string,
    resultJobId?: string,
    selection?: CardSelection,
    recovery?: RecoverableTurn,
    review?: LocalMaterial,
  ) {
    if(review && (!review.ready || resultJobId || selection || recovery)) return;
    const local=review?.ready;
    if (!question || !ready || pending.current || submitting.current) return;
    const bound=!local&&!chatOnly;
    if(bound&&!sameFocus(focus,display.current()))return;
    if(resultJobId&&!bound)return;
    if(recovery&&(!chatId||!canRecover(recovery,chatOnly?null:display.current(),chatId)))return;
    if(recovery)setContinuing(recovery.attempt.attempt);
    // A saved chat begins with an empty v1 shell. If the very first attempt
    // fails, a cold reopen can still discover its separately stored checkpoint.
    // No incomplete answer, request config or provider state is persisted.
    if(chatId&&!temporary&&book&&!selected){
      notebook.change(data=>data.chats.some(c=>c.id===chatId)||data.chats.length>=80?data:{...data,chats:[{id:chatId,title:question.slice(0,60),turns:[],updated:Date.now()},...data.chats]});
    }
    attemptRef.current=undefined;
    dismiss();
    showNode(false);
    const controller = new AbortController();
    pending.current = controller;
    // Ignore every late callback as soon as Stop is clicked. Keep the HTTP
    // stream open for the server's explicit cancellation acknowledgement.
    const accepting = () => pending.current === controller && !controller.signal.aborted;
    const id = ++sequence.current;
    const live = { id, bound, expected: bound?focus:null, navigating: false, navigation: new AbortController() };
    liveView.current = live;
    const revision = display.manualRevision?.();
    const start = performance.now();
    clientClock.current = { id, start };
    const turnConfig: AgentConfig = {
      ...effectiveConfig,
      model: model.trim(),
      key: key.trim(),
      endpoint: config.endpoint?.trim(),
    };
    const fixedReasoning = recovery ? recovery.fixedReasoning===true : override !== undefined && override !== "default";
    const source =
      providers[provider] +
      " · " +
      model.trim() +
      (override === undefined
        ? ""
        : " " + aiUi("· 推理选择") + " " + reasoningLabel(turnConfig));
    const steps: string[] = [];
    setTurns((items) => [
      ...items,
      {
        id,
        question,
        source,
        originAccess: grant.read,
        localSource: review && local ? {...review.intent,receipt:local.preview.receipt,
          ...(local.preview.packet.kind==="range"?{board:local.preview.packet.board,snapshotId:local.preview.packet.snapshotId}:{})} : undefined,
        snapshot: local ? (local.source.kind==="practice"?coachText("完局练习","Completed hand"):"Range Studio")+" · "+local.preview.receipt.slice(0,12) : chatOnly ? accessLabel : snapshot,
        suggestionScope: local||chatOnly ? undefined : suggestionScope(
          focus,
          suggestionFacts?.board,
          selection,
        ),
        location: local||chatOnly?"":location,
        steps: [],
        selection,
        startedAt: Date.now(),
        startedFocus: bound?modelFocus:undefined,
        activity: { phase: "preparing" },
      },
    ]);
    try {
      const outcome = await askAgent(
        {
          config: turnConfig,
          ...(fixedReasoning ? { fixedReasoning: true as const } : {}),
          focus:local?null:modelFocus,
          selection,
          question,
          ...(local||resultJobId?{history:[]}:history(turns,grant)),
          memory:local||resultJobId?undefined:memory || undefined,
          resultJobId,
        },
        controller.signal,
        (text) => {
          if (!accepting()) return;
          steps.push(text);
          patch(id, { steps: [...steps] });
        },
        {
          ...display,
          current:()=>bound?display.current():null,
          detached:()=>live.navigation.signal.aborted || display.manualRevision?.()!==revision,
          show: async (command) => {
            if (!bound || !accepting() || live.navigation.signal.aborted) return null;
            live.navigating = true;
            try {
              const shown = await display.show(command, live.navigation.signal);
              if (shown && accepting()) {
                live.expected = shown;
                patch(id, {displayedFocus: shown, draft: undefined, verifiedSteps: undefined});
              }
              return accepting() ? shown : null;
            } finally {
              live.navigating = false;
              if (accepting() && (display.manualRevision?.()!==revision || !sameFocus(live.expected, display.current())))
                detachView(live);
            }
          },
        },
        (activity) => {
          if (accepting())
            patch(id, { activity, draft: undefined });
        },
        (draft) => {
          if (accepting()) patch(id, { draft });
        },
        start,
        {conversation:chatId??temporaryId,temporary,parentAttempt:recovery?.attempt.attempt,
          attachment:local?{source:local.source,receipt:local.preview.receipt}:undefined,
          attempt:(attempt)=>{if(accepting()){attemptRef.current=attempt;patch(id,{attempt});}},
          step:(step)=>{
            if(!accepting())return;
            setTurns(items=>items.map(item=>item.id===id?{...item,
              verifiedSteps:[...(item.verifiedSteps??[]).filter(prev=>prev.ref.receiptSha256!==step.ref.receiptSha256),step].slice(-6)
            }:item));
          },
          coachEvidence:(e)=>{if(accepting())setTurns(items=>items.map(t=>t.id===id?{...t,coachEvidence:[...(t.coachEvidence??[]),e].slice(-12)}:t));},
          presentationAck:(a)=>{if(accepting())setTurns(items=>items.map(t=>t.id===id?{...t,presentationAcks:[...(t.presentationAcks??[]),a].slice(-16)}:t));},
        },
      );
      if (!accepting()) {
        if (outcome.proposal) release(outcome.proposal.id);
        return;
      }
      if(outcome.proposal){
        const attempt=lastAttempt();
        if(!bound || !attempt || attempt.state!=="complete" || attempt.turn!==outcome.trace?.turn){
          release(outcome.proposal.id);
          throw Error(aiUi("方案不再有效。"));
        }
        if(live.navigation.signal.aborted || !sameFocus(live.expected,display.current())){
          release(outcome.proposal.id);
          delete outcome.proposal;
        } else preview.current={id:outcome.proposal.id,scope:{
          turn:attempt.turn,conversation:attempt.conversation,attempt:attempt.attempt,
          focus:structuredClone(live.expected),
        }};
      }
      setTurns(items=>items.map(t=>{
        if(t.id!==id)return t;
        const finished={...t,outcome};
        return {...finished,archive:archiveReadings(finished)};
      }));
    } catch (e) {
      if (accepting())
        patch(id, {
          draft:undefined,activity:undefined,steps:[],
          ...(e instanceof AgentResponseError && e.latency
            ? { errorLatency: e.latency }
            : {}),
          error: e instanceof Error ? e.message : aiUi("未收到回答，请重试。"),
        });
    } finally {
      if (pending.current === controller) {
        liveView.current = null;
        pending.current = null;
        setContinuing(undefined);
      }
    }
  }
  const localGoal=!material&&!attachment&&!!focus&&/(转(牌)?[与和及、到 /→至跟]*河|turn.{0,18}river)/i.test(draft)&&/(诈唬|诈呼|bluff)/i.test(draft)&&/(少|不足|降低|减少|under|less|fewer|reduce)/i.test(draft);
  function researchLine(initial?:LineNote,priorGoal?:string) {
    if(!focus||!sameFocus(focus,display.current())||busy||limit||openingSource||material||attachment)return;
    if(initial&&!sameFocus(initial.focus,focus))return;
    dismiss();pick(false);openTools(false);manage(false);showNode(false);setSourceFailure("");
    const goal=priorGoal??(localGoal&&!initial?draft.trim():coachText("对手转河两街少诈唬，我该怎么回应？","How should I respond to turn and river underbluffing?"));
    editStudy({anchor:structuredClone(focus),goal,initial});
  }
  function recordLine(note:LineNote,task:CoachTask,answer:string){
    if(!study)return;
    const goal=study.goal;
    const id=++sequence.current;
    const item:Turn={id,question:goal.slice(0,2000),startedFocus:study.anchor,source:coachText("本机研究 · 未发送给模型","Local study · not sent to a model"),lineNote:note,
      snapshot:note.focus.studyId.slice(0,10)+" · "+note.reduction+"%"+(note.contrast?" / "+note.contrast.peer+"%":""),location:JSON.stringify(note.focus.path),
      steps:[coachText("核对两街原档与候选组合","Checked candidates on each street"),coachText("手动确认配对实验","Paired job approved")],
      decision:{type:"job",task},outcome:{answer,context:"coach-underbluff/1 "+note.receipt}};
    setTurns(prev=>[...prev,item]);showNode(false);editStudy(undefined);
    if(draft.trim()===goal)setDraft("");
  }
  function openReading(s:CoachReading) {
    const {studyId,path,seat,board}=s.ref.identity;
    void originalStudy({focus:{studyId,path,seat,combo:s.hand?.combo,panel:"strategy"}},board);
  }
  function originalStudy(n:Pick<LineNote,"focus">,board?:string[]){
    return visitSource(signal=>locate({studyId:n.focus.studyId,path:n.focus.path,panel:"strategy",seat:n.focus.seat,combo:n.focus.combo},display,signal,board));
  }
  function openResult(jobId:string,studyId:string) {
    const before=display.current();
    void visitSource(async signal=>{
      const checked=await jobState(jobId,signal);
      signal.throwIfAborted();
      if(checked.status!=="succeeded"||checked.studyId!==studyId)
        throw Error(coachText("作业与结果档案不符，已阻止打开。","This study does not match the completed job."));
      if(!sameFocus(before,display.current()))
        throw Error(aiUi("画面已切换，请重新定位。"));
      return locate({studyId,path:[],panel:"strategy",...checked.hero},display,signal);
    });
  }
  async function visitSource(show:(signal:AbortSignal)=>Promise<unknown>){
    if(busy||openingSource)return;
    const c=new AbortController();locating.current=c;setOpeningSource(true);setSourceFailure("");
    try{await show(c.signal);}
    catch(e){if(!c.signal.aborted)setSourceFailure(e instanceof Error?e.message:coachText("不能定位原档。","Could not locate the source."));}
    finally{if(!c.signal.aborted){locating.current=null;setOpeningSource(false)}}
  }
  function submit() {
    if(material){
      if(!material.ready || !material.draft.trim() || !ready || busy) return;
      void send(material.draft.trim(),undefined,undefined,undefined,material);
      setMaterial(undefined);
      return;
    }
    if (!draft.trim() || !ready || busy) return;
    void send(draft.trim(), undefined, attachment);
    attach(undefined);
    openTools(false);
    setDraft("");
  }
  async function stop() {
    const c = pending.current, a = attemptRef.current;
    const id = liveView.current?.id;
    if (!c || id === undefined) return;
    // Detach now. Only this attempt's status may change after the ACK.
    pending.current = null;
    liveView.current?.navigation.abort();
    liveView.current = null;
    attemptRef.current = undefined;
    setContinuing(undefined);
    patch(id, {
      draft: undefined, activity: undefined, steps: [], verifiedSteps:undefined, coachEvidence: undefined, presentationAcks: undefined,
      attempt: undefined,
      error: coachText("已停止等待，正在确认取消。", "Stopped waiting. Confirming cancellation."),
    });
    let confirmed = false;
    if (a?.state === "running") {
      let timeout: number | undefined;
      try {
        confirmed = await Promise.race([
          cancelAgentAttempt(a.conversation, a.turn, a.attempt).then(r => r.cancelled),
          new Promise<boolean>(resolve => { timeout = window.setTimeout(() => resolve(false), 1500); }),
        ]);
      } catch { /* Local stop does not imply server confirmation. */ }
      finally { window.clearTimeout(timeout); }
    }
    c.abort();
    patch(id, { error: confirmed
      ? coachText("已取消本轮。", "Turn cancelled.")
      : coachText("已停止本地等待，远端请求可能已产生费用。", "Stopped waiting locally. The provider request may already have incurred cost.") });
  }
  function edit(text: string) {
    openTools(false);
    setDraft(text);
    input.current?.focus();
  }

  function recoveryCard(row:RecoverableTurn){
            const available=!!chatId&&canRecover(row,modelFocus,chatId);
            return <div key={row.attempt.attempt} className="rl-answer-support" data-recoverable-turn>
              <div className="rl-tutor-row"><b>{coachText("继续分析","Continue analysis")}</b>
                <button type="button" disabled={!available||!ready||busy||!!continuing}
                  onClick={()=>void send(row.question,undefined,row.selection,row)}>
                  {coachText("继续","Continue")}
                </button>
              </div>
              <div className="rl-recovery-question" title={row.question}>{row.question}</div>
              {row.focus&&<small>{coachText("原节点","Original node")} · {row.focus.seat===0?"OOP":"IP"} · {row.focus.path.length?row.focus.path.join(" / "):coachText("根节点","Root")}</small>}
              <small>{available?coachText("继续可能产生新的模型费用。","Continuing may incur a new provider charge."):
                coachText("请先回到原来的节点、席位与选牌。","Return to the original node, seat and selection first.")}</small>
            </div>;
  }
  if(drills&&active)return <CoachDrill close={()=>showDrills(false)}
    review={target=>reviewSource({kind:"practice",...target})}
    goal={!temporary&&book&&!storageError?goal=>{
      showDrills(false);setTrainingGoal(goal);manage(true);
    }:undefined}/>;
  if(study)return <CoachAdjustment active={active} {...study} display={display} focus={focus}
    close={()=>editStudy(undefined)} freeze={setConfirming} record={recordLine}/>;
  const orderedRecovery=[...recoverable].sort((a,b)=>Number(!!chatId&&canRecover(b,modelFocus,chatId))-Number(!!chatId&&canRecover(a,modelFocus,chatId))||b.createdAtMs-a.createdAtMs);
  return (
    <div className="rl-tutor-thread" hidden={!active}>
      <div className="rl-tutor-row rl-tutor-session">
        <button
          disabled={busy||accessPending}
          aria-expanded={managing}
          onClick={() => {
            manage(!managing);showAccess(false);
            openTools(false);
          }}
        >
          {managing ? aiUi("返回对话") : aiUi("会话与记忆")}
        </button>
        <span role="status" title={storageError || status}>
          {status}
        </span>
        <button type="button" data-open-access data-library={grant.read==="library"}
          title={coachText("模型权限","Model access")} aria-expanded={accessOpen}
          onClick={()=>{manage(false);showAccess(!accessOpen);openTools(false);}}>
          {accessLabel}{grant.plans?" +":""}
        </button>
        <button
          aria-pressed={sharing}
          onClick={toggle}
          disabled={!focus && !sharing}
          title={aiUi("供已授权的外部客户端读取当前选择")}
        >
          {sharing ? aiUi("停止共享") : aiUi("共享当前视图")}
        </button>
      </div>
      {managing && (
        <AgentNotebook
          key={book ? "loaded" : "loading"}
          data={notebook}
          trainingGoal={trainingGoal}
          scope={scope}
          selected={selected}
          select={select}
          recovery={
        <section className="rl-agent-recovery" aria-label={coachText("查找待续问题","Find unfinished analyses")}>
          <button type="button" disabled={!book||!!storageError||!destination||busy} onClick={()=>void discoverRecovery()}>
            {coachText("查找其他未完成对话","Find other unfinished conversations")}
          </button>
          {discoveryStatus&&<small role="status">{discoveryStatus}</small>}
          {discovered.slice(0,6).map(row=><div className="rl-answer-support" key={row.attempt.attempt} data-discovered-recovery>
            <div>{row.question}</div>
            {row.focus&&<small>{coachText("原节点","Original node")} · {row.focus.seat===0?"OOP":"IP"} · {row.focus.path.length?row.focus.path.join(" / "):coachText("根节点","Root")}</small>}
            <button type="button" disabled={!book||book.chats.length>=80||busy} onClick={()=>openDiscovered(row)}>
              {coachText("打开待续对话","Open unfinished conversation")}
            </button>
          </div>)}
        </section>
          }
        />
      )}
      <div hidden={managing} className="rl-tutor-context">
        {accessOpen&&<CoachAccess grant={grant} remember={remembered} canSave={!temporary&&!!book&&!storageError}
          busy={accessPending||revising||latest?.decision?.type==="submitting"}
          update={(next,keep)=>void updateAccess(next,keep)} close={()=>showAccess(false)}/>}
        {accessError&&<span role="alert">{accessError}</span>}
        {chatOnly&&!accessOpen&&!material&&<small>{coachText("仅对话，不读取当前节点。","Chat only. No node access.")}</small>}
        {material&&<div className="rl-tutor-row">
          <strong>{material.intent.kind==="practice"?coachText("完局练习","Completed hand"):"Range Studio"}</strong>
          <button type="button" onClick={()=>setMaterial(undefined)}>{coachText("取消材料","Close source")}</button>
        </div>}
        {!material && !accessOpen && !chatOnly && !focus && (
          <div className="rl-tutor-muted" role="status">
            {focusReasons[issue][locale === "en" ? 1 : 0]}
          </div>
        )}
        {!material && !accessOpen && !chatOnly && focus && (
          <div className="rl-tutor-row">
            <div>
              <strong>
                <CardText text={snapshot} />
              </strong>
              <span title={line}>
                <CardText
                  text={
                    line ||
                    (focus.path.length ? aiUi("正在读取行动…") : aiUi("根节点"))
                  }
                />
                {!focus.combo && " " + aiUi("· 未指定实体手牌")}
              </span>
            </div>
            {latest && (
              <button onClick={() => showNode(!nodeOnly)}>
                {nodeOnly ? aiUi("返回对话") : aiUi("节点数据")}
              </button>
            )}
          </div>
        )}
        {!accessOpen&&!material&&!factsVisible&&<CoachIndex turns={turns} jump={id=>{
          const target=log.current?.querySelector<HTMLElement>(`article[data-turn="${id}"]`);
          target?.focus({preventScroll:true});
          target?.scrollIntoView({block:"start"});
        }}/>}
        {notice && (
          <div className="rl-tutor-muted" role="status">
            <AgentServiceNotice message={notice} />
          </div>
        )}
      </div>
      {material&&<div className="rl-tutor-scroll" hidden={managing}>
        <CoachSourcePane material={material} destination={destination}
          change={patch=>setMaterial(current=>current?.intent===material.intent?{...current,...patch}:current)}/>
      </div>}
      <div className="rl-tutor-scroll" hidden={managing || !factsVisible}>
        {children}
      </div>
      <div
        className="rl-tutor-scroll"
        hidden={managing || !!material || factsVisible}
        ref={log}
        aria-label={aiUi("对话记录")}
      >
        {!latest && (
          <div className="rl-tutor-start">
            <strong>{aiUi("想研究哪一手牌？")}</strong>
            <div className="rl-tutor-muted">
              {aiUi("从解库接着研究，或选好手牌与公共牌，规划新的行动树。")}
            </div>
            <button onClick={() => pick(true)}>{aiUi("♠ 选牌提问")}</button>
            {starterInScreen && suggestionChips}
          </div>
        )}
        {turns.map(
          ({
            id,
            question,
            selection,
            source,
            snapshot,
            location,
            steps,
            outcome,
            error,
            errorLatency,
            attempt,coachEvidence,presentationAcks,localSource,verifiedSteps,lineNote,archive,
            decision,
            activity,
            startedAt, startedFocus, displayedFocus, detached,
            draft: draftText,
          }) => (
            <article className="rl-tutor-turn" key={id} data-turn={id} tabIndex={-1}>
              <div className="rl-tutor-question">
                {selection && (
                  <div>
                    <CardText text={describeSelection(selection)} />
                  </div>
                )}
                <div>
                  <CardText text={question} />
                </div>
                {location ? (
                  <details className="rl-tutor-muted">
                    <summary>
                      {aiUi("提问时 ·")} <CardText text={snapshot} />
                    </summary>
                    <CardText text={location} />
                  </details>
                ) : (
                  <div className="rl-tutor-muted">
                    {aiUi("提问时 ·")} <CardText text={snapshot} />
                  </div>
                )}
              </div>
              <TurnOrigin original={displayedFocus ?? startedFocus} focus={focus} disabled={busy}
                reopen={outcome ? target=>void visitSource(signal=>locate(target,display,signal)) : undefined}/>
              {!outcome?.trace && <div className="rl-evidence-process">
                <div className="rl-tutor-muted">{source}</div>
                {!detached && !!steps.length && !outcome?.trace && (startedFocus === undefined || sameFocus(displayedFocus ?? startedFocus,focus)) && (
                  <details className="rl-tutor-steps" aria-live="polite">
                    <summary>
                      {outcome || error
                        ? aiUi("研究过程 ·") +
                          " " +
                          steps.length +
                          " " +
                          aiUi("步")
                        : steps.at(-1)}
                    </summary>
                    <ol>
                      {steps.map((step, index) => (
                        <li key={index}>{step}</li>
                      ))}
                    </ol>
                  </details>
                )}
              </div>}
              {!detached&&!!verifiedSteps?.length&&!error&&!outcome&&sameFocus(displayedFocus??startedFocus??null,focus)&&
                <StepFacts steps={verifiedSteps}/>}
              {errorLatency && <AgentLatency latency={errorLatency} />}
              {attempt && attempt.state!=="running" && attempt.state!=="complete" && (
                <div className="rl-answer-support" role="status" data-agent-coverage={attempt.coverage.state}>
                  <b>{coachText("本轮未完整回答","This answer is incomplete")}</b>
                  {attempt.coverage.missing.includes("RANGE_EVIDENCE_INCOMPLETE")&&<small>{coachText("分组数据只覆盖档内可查的组合。","Group figures cover only the available combos.")}</small>}
                  {attempt.coverage.missing.includes("VALUE_ABSENT_IN_ARCHIVE")&&<small>{coachText("此档未提供所需价值数据。","The archive does not provide the requested values.")}</small>}
                  {attempt.recovery==="explicit-continue" && <small>{coachText("可继续核实，可能产生新的模型费用。","You can continue checking; a new provider request may incur cost.")}</small>}
                </div>
              )}
              {!outcome && !error && startedAt !== undefined && activity ? (
                <AgentActivity
                  activity={activity}
                  startedAt={startedAt}
                  draft={startedFocus === undefined || sameFocus(displayedFocus ?? startedFocus,focus) ? draftText : undefined}
                />
              ) : (
                <AgentResult
                  outcome={outcome}
                  coachEvidence={attempt?confirmedCoachEvidence(coachEvidence??[],attempt):archive?.groups}
                  question={question}
                  error={error}
                  waiting={!steps.length && !outcome}
                  focus={focus}
                  disabled={busy}
                  display={display}
                  edit={edit}
                />
              )}
              {outcome?.trace && <AgentTrace trace={outcome.trace}>
              {presentationAcks?.length&&!["revoked","stale-context","cancelled"].includes(attempt?.failure??"")&&(()=>{
                const a=presentationAcks.at(-1)!;
                const live=display.renderedProof?.(a.requestId);
                const current=a.status==="rendered"&&!!a.actual&&!!live&&JSON.stringify(live)===JSON.stringify(a.actual)&&matchesProofFocus(focus,a.actual);
                return <small className="rl-tutor-muted" data-presentation-ack={a.status}
                  data-presentation-request={a.requestId} data-rendered-revision={a.viewRevision} data-current={current}>
                  {a.status==="rendered"?(current?coachText("来源视图已核实","Source view verified"):coachText("原来源曾显示","Previous source view verified")):
                    coachText("未确认来源视图","Source view not confirmed")}
                </small>;
              })()}
                <div className="rl-tutor-muted">{source}</div>
                {attempt && <div>{coachText("已核实","Verified")} {attempt.coverage.verified.length} · {coachText("待核实","Missing")} {attempt.coverage.missing.length}</div>}
              </AgentTrace>}
              {archive&&outcome&&<PastReadings archive={archive} locate={openReading} disabled={busy||openingSource}/>}
              {outcome?.explanation &&
                outcome.explanation !== outcome.answer && (() => {
                  const transcript = localTranscript(outcome.answer);
                  return (
                  <details>
                    <summary>
                      {transcript
                        ? coachText("本轮核对原文", "Local check transcript")
                        : aiUi("完整原答与来源")}
                    </summary>
                    <div className="rl-tutor-answer">
                      {transcript ? (
                        <>
                          <small className="rl-tutor-muted">{coachText(
                            "原文可能只记录部分读数。未提供的值仅限对应回执，请按节点、席位和手牌核对上方证据。",
                            "This text can cover only part of the data. Missing values apply to that receipt. Check the node, seat and hand on the evidence above."
                          )}</small>
                          <div><CardText text={transcript} /></div>
                        </>
                      ) : (
                        <Answer text={outcome.answer} />
                      )}
                    </div>
                  </details>
                  );
                })()}
              {localSource&&<button type="button" data-recheck-source disabled={busy}
                onClick={()=>reviewSource(localSource,question)}>
                {coachText("复核原材料","Recheck source")}
              </button>}
              {error && !localSource && (
                <button
                  type="button"
                  onClick={() => {
                    attach(selection);
                    edit(question);
                  }}
                >
                  {aiUi("重新编辑")}
                </button>
              )}
              {latest?.id === id && outcome && !localSource && !chatOnly && !grant.plans &&
                !accessOpen && /预检|求解|建模|锁定|锁牌|node[ -]?lock|\b(?:solve|preflight|simulation)\b/iu.test(question) && (
                <button type="button" disabled={busy || accessPending} data-preview-access
                  onClick={() => {manage(false);showAccess(true);openTools(false);}}>
                  {coachText("查看计算方案权限（启动仍需确认）", "Review preview access (starting still requires confirmation)")}
                </button>
              )}
              {outcome?.unverified && (
                <details>
                  <summary>{aiUi("查看含未核对数字的模型原文")}</summary>
                  <div className="rl-tutor-answer">
                    <Answer text={outcome.unverified} />
                  </div>
                </details>
              )}
              {!outcome?.proposal && decision?.type === "job" && (
                <JobProgress
                  activeStudy={focus?.studyId}
                  task={decision.task}
                  onUpdate={(task) =>
                    patch(id, { decision: { type: "job", task } })
                  }
                  canAsk={ready && !busy && !chatOnly}
                  libraryAccess={grant.read==="library"}
                  openResult={busy || !!attachment || !!material ? undefined : openResult}
                  explain={send}
                />
              )}
              {lineNote&&decision?.type==="job"&&<div className="rl-tutor-row">
                <button type="button" disabled={busy||openingSource||!!attachment||!!limit}
                 onClick={()=>sameFocus(lineNote.focus,focus)?researchLine(lineNote,question):void originalStudy(lineNote)}>
                 {sameFocus(lineNote.focus,focus)?coachText("修改假设","Adjust hypothesis"):coachText("回原研究","Open original study")}
                </button>
                <small>{lineNote.reduction}%{lineNote.contrast?" / "+lineNote.contrast.peer+"%":""} · {lineNote.receipt.slice(0,10)}</small>
              </div>}
              {lineNote?.contrast&&decision?.type==="job"&&decision.task.sensitivity&&
                <CoachSensitivity key={decision.task.sensitivity.evidenceSha256} note={lineNote} report={decision.task.sensitivity}
                  activeStudy={focus?.studyId} open={originalStudy} disabled={busy||openingSource||!!attachment||!!limit}
                  explain={ready&&!busy&&!chatOnly?send:undefined}/>}
              {lineNote&&!lineNote.contrast&&decision?.type==="job"&&decision.task.status==="succeeded"&&lineNote.focus.studyId===focus?.studyId&&
                <CoachResponseSheet key={decision.task.jobId} id={id} turns={turns} note={lineNote} task={decision.task}
                 open={originalStudy} disabled={busy||openingSource||!!attachment||!!limit}/>}
              {outcome?.proposal && (
                <AgentProposal
                  key={outcome.proposal.id}
                  activeStudy={focus?.studyId}
                  proposal={outcome.proposal}
                  revising={revising}
                  onPreview={async (plan) => {
                    const prior = outcome.proposal;
                    const ticket = preview.current;
                    if (!prior || !ticket || ticket.id !== prior.id || busy || !sameFocus(ticket.scope.focus,display.current()))
                      throw Error(aiUi("方案不再有效。"));
                    revise(true);
                    setConfirming(true);
                    try {
                      const candidate = await replan(prior.id, plan, ticket.scope);
                      if (preview.current !== ticket || !sameFocus(ticket.scope.focus,display.current())) {
                        release(candidate.id);
                        return;
                      }
                      preview.current = {...ticket,id:candidate.id};
                      patch(id, {
                        outcome: {
                          ...outcome,
                          proposal: { ...candidate, scenario: prior.scenario },
                        },
                      });
                    } finally {
                      revise(false);
                      setConfirming(false);
                    }
                  }}
                  decision={decision}
                  accept={approve}
                  reject={dismiss}
                  onUpdate={(task) =>
                    patch(id, { decision: { type: "job", task } })
                  }
                  canAsk={ready && !busy && !chatOnly}
                  libraryAccess={grant.read==="library"}
                  openResult={busy || !!attachment || !!material ? undefined : openResult}
                  explain={send}
                />
              )}
            </article>
          ),
        )}
      </div>
      <div className="rl-tutor-compose" hidden={managing}>
      {!material && !managing && !!recoverable.length && (
        <section className="rl-agent-recovery" aria-label={coachText("待续问题","Recoverable questions")}>
          {orderedRecovery[0]&&recoveryCard(orderedRecovery[0])}
          {orderedRecovery.length>1&&<details>
            <summary>{coachText("其他待续","Other unfinished")} · {orderedRecovery.length-1}</summary>
            {orderedRecovery.slice(1,6).map(recoveryCard)}
          </details>}
        </section>
      )}
        {active && picking && (
          <CardPicker
            selected={attachment}
            current={
              focus && cards
                ? { board: cards, combo: focus.combo, seat: focus.seat }
                : undefined
            }
            close={() => pick(false)}
            apply={(v) => {
              attach(v);
              pick(false);
              input.current?.focus();
            }}
          />
        )}
        {tools && (
          <div className="rl-tools">
            <div className="rl-tutor-row">
              <strong>{aiUi("研究工具")}</strong>
              <button onClick={() => openTools(false)}>{aiUi("关闭")}</button>
            </div>
            <div>
              <button type="button" data-underbluff disabled={busy||!!limit||!!attachment||!focus}
                title={!focus?coachText("请先打开研究","Open a study first"):coachText("只读本机数据，计算需确认","Read local data. Confirmation required to compute.")}
                onClick={()=>researchLine()}>
                {coachText("转河少诈唬 · 本机","Underbluff · local")}
              </button>
              {hasDrills&&<button type="button" data-open-drills disabled={busy||accessPending}
                onClick={()=>{dismiss();openTools(false);showAccess(false);showDrills(true);}}>
                {coachText("下一步练什么 · 本机","Practice focus · local")}
              </button>}
              <button type="button" disabled={busy} data-range-source
                onClick={()=>reviewSource({kind:"range"})}>
                {coachText("核对范围快照","Review range snapshot")}
              </button>
              {prompts.map(([name, prompt]) => (
                <button key={name} onClick={() => edit(prompt)}>
                  {name}
                </button>
              ))}
            </div>
            <div className="rl-tutor-row">
              <span className="rl-tutor-muted">
                {aiUi("选择后可修改问题，发送才调用模型。")}
              </span>
              <button
                disabled={!latest || busy || (!!storageError && !temporary)}
                onClick={() => {
                  dismiss();
                  setTurns([]);
                  showNode(false);
                  setDraft("");
                  attach(undefined);
                  openTools(false);
                }}
              >
                {aiUi("清空历史")}
              </button>
            </div>
          </div>
        )}
        {!material && attachment && (
          <div className="rl-tutor-row rl-attached">
            <button onClick={() => pick(true)}>
              <CardText text={describeSelection(attachment)} />
            </button>
            <button
              aria-label={aiUi("移除选牌")}
              onClick={() => attach(undefined)}
            >
              ×
            </button>
          </div>
        )}
        {!starterInScreen && suggestionChips}
        {sourceFailure&&<span role="alert">{sourceFailure}</span>}
        {localGoal&&!busy&&!tools&&!composing&&<button type="button" data-local-question disabled={!!limit} onClick={()=>researchLine()}>
          {coachText("在本机研究两街 · 不发给模型","Investigate both streets locally · no model")}</button>}
        <AgentComposer input={input} draft={material?.draft??draft} active={active&&!managing}
          material={!!material}
          changeDraft={text=>material?setMaterial({...material,draft:text}):setDraft(text)}
          onCompositionStart={()=>setComposing(true)}
          onCompositionEnd={()=>setComposing(false)}
          composing={composing}
          suggestionsAvailable={!!candidates.length}
          dismissSuggestions={dismissPromptSuggestions}
          placeholder={
            readingNode && destination ? focusReasons.loading[locale==="en"?1:0] :
            material && ready ? coachText("就本次材料提问…","Ask about this source…") : ready
              ? t("askPrompt")
              : transportRequired
                ? t("needStrength")
                : destination
                  ? status
                  : t("needConfig")
          }
          chooseCards={()=>{openTools(false);pick(true);}}
          toolsOpen={tools} toggleTools={()=>openTools(!tools)}
          config={config} override={override} chooseReasoning={chooseReasoning}
          destination={destination} transportRequired={transportRequired} ready={ready&&(!material||!!material.ready)}
          busy={!!busy} waiting={waiting} settings={settings} send={submit} stop={()=>void stop()}
          contextDescription={material?
            destination+" · "+coachText("仅发送本次问题和材料摘要。","Only the question and selected facts are sent.") :
            (destination ? destination+" "+aiUi("· 推理选择")+" "+reasoningLabel(effectiveConfig)+"\n" : "")+
            aiUi("会发送对话、摘要")+(memory?aiUi("、偏好记忆"):"")+
            (chatOnly?coachText("及手动附件，不含当前研究。"," and explicit attachments. No current study."):
              aiUi("和工具数据。可多次调用并切换画面，计算需确认。"))
          }
        />
      </div>
    </div>
  );
}
