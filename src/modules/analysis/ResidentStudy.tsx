import {
  useState,
  useRef,
  useEffect,
  useMemo,
  type ComponentProps,
  type ReactNode,
} from "react";
import { HuResearchWorkbench } from "./HuResearchWorkbench";
import { residentRequest, type ResidentKey } from "./ResidentFlopPanel";
import type { ResidentStudyView } from "../../../runtime/engines/resident-flop";
import { comboHand } from "./workbench-data";
import { actionLabel } from "./action-label";
import { ArchiveDeals } from "./archive-deals";
import { ChanceReport } from "./ChanceReport";
import type { ChanceReportView } from "./chance-report";
import s from "./RealAnalysisPage.module.css";
export type { ResidentKey };
type Props = ComponentProps<typeof HuResearchWorkbench>;
type Path = NonNullable<Props["turnPath"]>;
type Loaded = { view: ResidentStudyView; path: Path };
const noRequest = () => {};
function restore(id: string): Path {
  try {
    const saved = JSON.parse(
      localStorage.getItem("riverline.gpu.path." + id) ?? "[]",
    );
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}
export function ResidentStudy({
  session,
  onExit,
  appearance,
}: {
  session: ResidentKey;
  onExit: () => void;
  appearance: ReactNode;
}) {
  const [data, setData] = useState<Loaded>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [reportView, setReportView] = useState<ChanceReportView>();
  const [progress, setProgress] = useState<number>();
  const [evaluationError, setEvaluationError] = useState("");
  const [metric, setMetric] = useState<Props["metric"]>("strategy");
  const [filters, setFilters] = useState<Props["filters"]>();
  const [hero, setHero] = useState("");
  const [player, setPlayer] = useState<0 | 1>(0);
  const loading = useRef(false);
  async function go(path: Path, openReport = false) {
    if (loading.current) return;
    loading.current = true;
    setPending(true);
    setError("");
    try {
      const view = await residentRequest<ResidentStudyView>({
        op: "study",
        ...session,
        path,
      });
      setData({ view, path });
      setReportView(
        openReport
          ? { path, labels: [], sort: "card", descending: false }
          : undefined,
      );
      setEvaluationError("");
      setPlayer(view.position.actor ?? 0);
      setHero("");
      setFilters(undefined);
      setMetric("strategy");
      try {
        localStorage.setItem(
          "riverline.gpu.path." + session.id,
          JSON.stringify(path),
        );
      } catch {
        /* storage disabled */
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "存档读取失败");
    } finally {
      setPending(false);
      loading.current = false;
    }
  }
  useEffect(() => {
    void go(restore(session.id));
  }, [session.id]);
  const view = data?.view,
    p = view?.position,
    path = data?.path ?? [];
  const evaluation = view?.evaluation;
  const lastDeal = path.map((s) => s.kind).lastIndexOf("deal");
  async function evaluate() {
    if (loading.current) return;
    loading.current = true;
    setEvaluationError("");
    setProgress(0);
    try {
      await residentRequest({ op: "evaluate", ...session }, (event) =>
        setProgress(event.rounds),
      );
    } catch (error) {
      setEvaluationError(
        error instanceof Error ? error.message : "生成 EV 失败",
      );
      return;
    } finally {
      loading.current = false;
      setProgress(undefined);
    }
    await go(path, !!reportView);
  }
  const generate = (
    <button
      type="button"
      disabled={pending || progress !== undefined}
      onClick={() => void evaluate()}
      title="按已保存策略求值，生成独立研究档。大树可能需要数 GiB 磁盘空间。"
    >
      {progress === undefined
        ? "生成 EV 与报告"
        : progress === 50
          ? "保存研究数据…"
          : `计算 EV · ${progress} / 50`}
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
        <header className="hu-product-nav">
          <a href="/solver/real" className="hu-product-brand">
            riverline
          </a>
          <nav aria-label="主导航">
            <a href="/solver/real" aria-current="page">
              研究
            </a>
            <a href="/play">练习</a>
            <a href="/ranges">Range Studio</a>
          </nav>
          <div className="hu-nav-controls">{appearance}</div>
        </header>
        <header className="hu-compact-bar" aria-label="GPU 研究工具">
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
          <div className="hu-compact-actions">
            {p && (
              <small title="摊牌权益按双方到达范围计算。EV 来自当前固定策略。">
                路径概率{" "}
                {p.absoluteReach > 0 && p.absoluteReach < 0.00001
                  ? "<0.001"
                  : (100 * p.absoluteReach).toFixed(3)}
                %{p.equityUnavailable && " · 权益暂不可用"}
                {view?.evaluationState === "invalid" && " · EV 校验失败"}
                {view?.evaluationState === "unsupported" && " · 无逐手 EV"}
                {view?.stopReason === "gpu-checkpoint-target" &&
                  " · 检查点达到目标"}
              </small>
            )}
            {view?.evaluationState === "available" && generate}
            <button
              disabled={pending || progress !== undefined || !path.length}
              onClick={() => void go([])}
            >
              回到翻牌
            </button>
            <button disabled={progress !== undefined} onClick={onExit}>
              返回配置
            </button>
          </div>
        </header>
      </div>
      <div className="study-postflop">
        {evaluationError && (
          <div role="alert" className={s.notice}>
            {evaluationError}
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
                archive={{
                  resident: true,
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
                loading={pending || progress !== undefined}
                error={error || undefined}
                hero={hero}
                metric={metric}
                filters={filters}
                onFilters={setFilters}
                onMetric={setMetric}
                onPlayer={(v) => {
                  setPlayer(v);
                  setFilters(undefined);
                  setHero("");
                  setMetric(v === p.actor ? "strategy" : "weight");
                }}
                onInspect={setHero}
                onContinue={(index) => advance(index)}
                onDepth={(depth) => void go(path.slice(0, depth))}
                reportOpen={!!reportView}
                onReport={() =>
                  setReportView({
                    path,
                    labels: [],
                    sort: "card",
                    descending: false,
                  })
                }
                report={
                  view?.evaluationState ===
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
                      {!evaluation ? (
                        view?.evaluationState === "invalid" ? (
                          "研究数据校验失败，保留原策略。"
                        ) : (
                          generate
                        )
                      ) : lastDeal >= 0 ? (
                        <button
                          onClick={() => void go(path.slice(0, lastDeal), true)}
                        >
                          查看{p.board.length === 5 ? "河牌" : "转牌"}报告
                        </button>
                      ) : (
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
