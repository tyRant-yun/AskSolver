import { studyTerm } from "../../i18n/study-copy";
import {
  useState,
  useRef,
  useEffect,
  useMemo,
  type ComponentProps,
  type ReactNode,
} from "react";
import { HuResearchWorkbench } from "./HuResearchWorkbench";
import type { HuAttribution } from "./HuAttributionView";
import { residentRequest, type ResidentKey } from "./gpu-adapter";
import type { ResidentStudyView } from "../../../runtime/engines/resident-flop";
import { comboHand } from "./workbench-data";
import { NodeAvailability } from "./NodeAvailability";
import { ResearchLock } from "./constraints/ResearchLock";
import { residentResearchFocus } from "./resident-research-focus";
import { actionLabel } from "./action-label";
import { postflopActionLineReachDetail } from "./postflop-line-reach";
import { ArchiveDeals } from "./archive-deals";
import { lazy, Suspense } from "react";
const ResidentFlops = lazy(() =>
  import("./ResidentFlops").then((m) => ({ default: m.ResidentFlops })),
);
import { ResidentTools } from "./ResidentTools";
import type { StudyDraft } from "./study-templates";
import { ChanceReport } from "./ChanceReport";
import type { ChanceReportView } from "./chance-report";
import s from "./RealAnalysisPage.module.css";
export type { ResidentKey };
type Props = ComponentProps<typeof HuResearchWorkbench>;
type Path = NonNullable<Props["turnPath"]>;
type Loaded = { view: ResidentStudyView; path: Path };
const noRequest = () => {};
function restore(id: string): Path | undefined {
  try {
    const saved = JSON.parse(
      localStorage.getItem("riverline.gpu.path." + id) ?? "null",
    );
    return Array.isArray(saved) ? saved : undefined;
  } catch {
    return undefined;
  }
}
export function ResidentStudy({
  session,
  onEdit,
  onOpen,
  onExit,
  appearance,
}: {
  session: ResidentKey;
  onEdit: (draft: StudyDraft) => void;
  onOpen: (key: ResidentKey) => void;
  onExit: () => void;
  appearance: ReactNode;
}) {
  const [data, setData] = useState<Loaded>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [reportView, setReportView] = useState<ChanceReportView>();
  const [metric, setMetric] = useState<Props["metric"]>("strategy");
  const [filters, setFilters] = useState<Props["filters"]>();
  const [hero, setHero] = useState("");
  const [pickedHand, setPickedHand] = useState<{ key: string; hand: string }>();
  const [player, setPlayer] = useState<0 | 1>(0);
  const loading = useRef(false);
  const reading = useRef<AbortController | undefined>(undefined);
  async function go(requested: Path | undefined, openReport = false, includeEv = false) {
    if (loading.current) return;
    reading.current?.abort();
    const request = new AbortController();
    reading.current = request;
    loading.current = true;
    setPending(true);
    setError("");
    let shown = false;
    function show(view: ResidentStudyView, path: Path) {
      shown = true;
      loading.current = false;
      setPending(false);
      setData({ view, path });
      setReportView(
        openReport
          ? { path, labels: [], sort: "card", descending: false }
          : undefined,
      );
      if (data && JSON.stringify(data.path) === JSON.stringify(path)) return;
      const saved =
        !data &&
        view.saved &&
        JSON.stringify(view.saved.path) === JSON.stringify(path)
          ? view.saved
          : undefined;
      setPlayer(saved?.player ?? view.position.actor ?? 0);
      setHero(saved?.hero ?? "");
      setPickedHand(undefined);
      setFilters(undefined);
      setMetric((current) => {
        const next = saved?.metric ?? current;
        return next === "ev" && !view.evaluation ? "strategy" : next;
      });
      try {
        localStorage.setItem(
          "riverline.gpu.path." + session.id,
          JSON.stringify(path),
        );
      } catch {
        /* storage disabled */
      }
    }
    try {
      const read = (path: Path, findBookmark: boolean) =>
        residentRequest<ResidentStudyView>({ op: "study", ...session, path, includeEv }, undefined, {
          signal: request.signal,
          onNode: (view) => {
            if (reading.current !== request || request.signal.aborted) return;
            if (!findBookmark || !view.saved?.path.length) show(view, path);
          },
        });
      let path = requested ?? [];
      let view = await read(path, requested === undefined);
      if (reading.current !== request || request.signal.aborted) return;
      if (requested === undefined && view.saved?.path.length) {
        // A stale bookmark must never prevent the verified root from opening.
        const bookmark = view.saved.path;
        try {
          view = await read(bookmark, false);
          path = bookmark;
        } catch (error) {
          if (shown) throw error;
        }
      }
      if (reading.current !== request || request.signal.aborted) return;
      if (shown) setData({ view, path });
      else show(view, path);
    } catch (e) {
      if (reading.current !== request || request.signal.aborted) return;
      if (shown) {
        setData((current) => current && ({
          ...current,
          view: {
            ...current.view,
            equityPending: false,
            evaluationPending: undefined,
            position: { ...current.view.position, equityUnavailable: true },
          },
        }));
      } else {
        setError(e instanceof Error ? e.message : "存档读取失败");
      }
    } finally {
      if (reading.current === request && !shown) {
        setPending(false);
        loading.current = false;
      }
    }
  }
  useEffect(() => {
    void go(restore(session.id));
    return () => {
      reading.current?.abort();
      reading.current = undefined;
      loading.current = false;
    };
  }, [session.id, session.manifest]);
  const view = data?.view,
    p = view?.position,
    path = data?.path ?? [];
  const evaluation = view?.evaluation;
  const selectionKey = JSON.stringify([session.id, session.manifest, path, player]);
  const focus = residentResearchFocus(session, view, path, player, pending || !!error,
    pickedHand?.key === selectionKey ? pickedHand.hand : undefined);
  const lineReach = useMemo(
    () =>
      p?.kind === "decision" && p.root
        ? postflopActionLineReachDetail(
            [p.root[0], p.root[1]],
            p.board.slice(0, 3),
            p.rows[player],
            p.board,
            player,
          )
        : undefined,
    [p, player],
  );
  const previous = p?.previous;
  const lastDeal = path.map((s) => s.kind).lastIndexOf("deal");
  const readEv = (
    <button
      type="button"
      disabled={pending || view?.evaluationPending}
      onClick={() => void go(path, !!reportView, true)}
    >
      {view?.evaluationPending ? "正在计算节点 EV…" : "查看节点 EV"}
    </button>
  );
  const ranges = useMemo(
    () =>
      p?.rows.map((side, s) => ({
        label: s ? "IP" : "OOP",
        rows: side.map((r, i) => ({
          ...r,
          hand: comboHand(r.combo),
          evBb: evaluation?.values[s][i].evBb ?? null,
          actionEvBb: evaluation?.values[s][i].actionEvBb ?? null,
          availability:
            r.conditionalProbability === 0
              ? "unreachable"
              : p.actor === s
                ? "available"
                : "not-actor",
        })),
      })),
    [p, evaluation],
  );
  const advance = (index: number, depth = path.length) =>
    void go([...path.slice(0, depth), { kind: "action", index }]);
  return (
    <>
      <div className="study-command-row">
        <div className="hu-nav-controls">{appearance}</div>
        <header className="hu-compact-bar" data-surface="resident-tools" aria-label={studyTerm("GPU 研究工具")}>
          <div className="hu-compact-identity">
            <b>GPU</b>
            <span
              title={
                view
                  ? view.nodes.toLocaleString() +
                    " 节点 · 峰值 " +
                    (view.peak / 1048576).toFixed(1) +
                    " MiB · 半 NashConv " +
                    view.halfPct.toFixed(4) +
                    "%（GPU 检查值）"
                  : "正在校验存档"
              }
            >
              {view
                ? view.algorithm +
                  " · " +
                  view.rounds +
                  (view.targetHalfPct != null ? " / " + view.roundLimit : "") +
                  " 轮"
                : "读取存档…"}
            </span>
          </div>
          <div className="hu-compact-actions resident-command-actions">
            <NodeAvailability issue={error ? "read-error" : pending || !view ? "loading" : focus ? "panel" : view.evaluationState === "unsupported" ? "unsupported" : view.evaluationState === "invalid" ? "read-error" : "raw"} source={session} position={p ? { path, board:p.board, seat:player } : undefined}/>
            <ResearchLock managed={false} pending={pending || !view} readError={!!error} convert={p && view?.evaluationState !== "unsupported" && !error ? {source:session,position:{path,board:p.board,seat:player}} : undefined} />
            <small
              className="resident-path-probability"
              title={[
                p?.equityUnavailable && "权益暂不可用",
                view?.evaluationState === "invalid" && "EV 校验失败",
                view?.evaluationState === "unsupported" && "无逐手 EV",
                view?.stopReason === "gpu-checkpoint-target" && "检查点达到目标",
                "摊牌权益按双方到达范围计算。EV 来自当前固定策略。",
              ]
                .filter(Boolean)
                .join(" · ")}
            >
              路径概率{" "}
              {p
                ? p.absoluteReach > 0 && p.absoluteReach < 0.00001
                  ? "<0.001%"
                  : `${(100 * p.absoluteReach).toFixed(3)}%`
                : "—"}
            </small>
            <span className="resident-generate-slot">
              {view && (view.evaluationState === "available" || view.evaluationState === "invalid") && readEv}
            </span>
            {view?.configuration && (
              <ResidentTools
                view={view}
                current={{ path, player, hero, metric }}
                disabled={pending || !!view.evaluationPending}
                onEdit={onEdit}
                onOpen={onOpen}
                onArchived={() => void go(path, !!reportView)}
              />
            )}
            <button
              disabled={pending || !path.length}
              onClick={() => void go([])}
            >
              回到翻牌
            </button>
            <button onClick={onExit}>
              返回配置
            </button>
          </div>
        </header>
      </div>
      <div className="study-postflop">
        {view?.evaluationState === "invalid" && (
          <div role="alert" className={s.notice}>
            当前节点 EV 暂不可用。可重试，策略仍可查看。
          </div>
        )}
        {!p && (
          <div role="status" className={s.notice}>
            {error || "正在校验 GPU 策略并计算双方权益…"}
            {error && <button onClick={() => void go([])}>从翻牌重试</button>}
          </div>
        )}
        <div className={s.layout + " " + s.wide}>
          <section className={s.content + " study-content"}>
            {p && ranges && (
              <HuResearchWorkbench
                priorActionKey={
                  previous ? JSON.stringify([session.id, path]) : undefined
                }
                loadPriorAction={
                  previous
                    ? async () => ({
                        ...previous,
                        action: actionLabel(previous.action, previous.context),
                      })
                    : undefined
                }
                archive={{
                  focus,
                  onHand: focus ? hand => setPickedHand({ key: selectionKey, hand }) : undefined,
                  resident: true,
                  lineReach,
                  hasValues: !!evaluation,
                  terminalEv:
                    p.kind === "terminal" ? evaluation?.ev : undefined,
                  identity: session.id + session.manifest,
                  canSwitch: true,
                  notice: "GPU 固定策略",
                  ranges: [ranges[0], ranges[1]],
                  requestRanges: noRequest,
                }}
                rows={ranges[player].rows}
                path={[]}
                turnPath={path}
                pathLabels={path.map((step, i) => {
                  if (step.kind === "deal")
                    return (
                      (i === path.findIndex((s) => s.kind === "deal")
                        ? "转牌 "
                        : "河牌 ") + step.card
                    );
                  const col = p.history[i]!;
                  return (
                    (col.actor ? "IP " : "OOP ") +
                    actionLabel(col.actions[step.index], col.context)
                  );
                })}
                branch={{
                  read: async (depth) => p.history[depth] ?? undefined,
                  replace: (depth, index) => advance(index, depth),
                }}
                board={p.board}
                pot={p.context.potBb}
                remainingStacksBb={[p.stacks[0], p.stacks[1]]}
                chance={
                  p.deals && (
                    <ArchiveDeals
                      view={{ publicBoard: p.board, source: "resident" }}
                      deals={p.deals}
                      route={(index) =>
                        void go([
                          ...path,
                          { kind: "deal", card: p.deals![index].card },
                        ])
                      }
                    />
                  )
                }
                publicDeal={p.deals?.map(({ card, allowed }) => ({
                  card,
                  allowed,
                  onPick: () => void go([...path, { kind: "deal", card }]),
                }))}
                player={player}
                actor={p.actor}
                kind={p.kind}
                actions={p.actions}
                sizeContext={p.context}
                evScale={1}
                loading={pending}
                retainNodeWhileLoading
                equityStatus={
                  view?.equityPending
                    ? "正在计算权益…"
                    : p.equityUnavailable
                      ? "权益暂不可用"
                      : undefined
                }
                error={error || undefined}
                hero={hero}
                metric={metric}
                filters={filters}
                onFilters={setFilters}
                onMetric={setMetric}
                onPlayer={(v) => {
                  setPlayer(v);
                  setPickedHand(undefined);
                  setFilters(undefined);
                  setHero("");
                  setMetric(v === p.actor ? "strategy" : "weight");
                }}
                onInspect={setHero}
                onContinue={(index) => advance(index)}
                onDepth={(depth) => void go(path.slice(0, depth))}
                reportOpen={!!reportView}
                onAttribution={
                  view?.evaluationState !== "unsupported" && p.root && p.board.length >= 4 && p.kind !== "terminal"
                    ? (limit, actionIndex, riverCards) =>
                        residentRequest<HuAttribution>({
                          op: "attribute",
                          ...session,
                          path,
                          player,
                          limit,
                          actionIndex,
                          riverCards,
                        })
                    : undefined
                }
                onReport={() => {
                  if (p.kind === "chance" && !evaluation?.report && !view?.evaluationPending &&
                    view?.evaluationState === "available") {
                    void go(path, true, true);
                    return;
                  }
                  setReportView({
                    path,
                    labels: [],
                    sort: "card",
                    descending: false,
                  });
                }}
                report={
                  p.kind === "decision" &&
                  p.board.length === 3 &&
                  view?.configuration ? (
                    <Suspense fallback={<span>正在读取翻牌报告…</span>}>
                      <ResidentFlops view={view} path={path} />
                    </Suspense>
                  ) : view?.evaluationState ===
                    "unsupported" ? undefined : evaluation?.report &&
                    reportView ? (
                    <ChanceReport
                      fixed={{
                        identity: session.manifest,
                        rows: evaluation.report,
                      }}
                      view={reportView}
                      onView={setReportView}
                      onNavigate={(next) => void go(next)}
                    />
                  ) : (
                    <div className="hu-empty">
                      {lastDeal >= 0 && p.kind !== "chance" ? (
                        <button
                          onClick={() => void go(path.slice(0, lastDeal), true, true)}
                        >
                          查看{p.board.length === 5 ? "河牌" : "转牌"}报告
                        </button>
                      ) : p.kind === "chance" ? readEv : (
                        "走到发牌节点后，可比较全部公共牌。"
                      )}
                    </div>
                  )
                }
                onRefresh={() => void go(path)}
              />
            )}
          </section>
        </div>
      </div>
    </>
  );
}
