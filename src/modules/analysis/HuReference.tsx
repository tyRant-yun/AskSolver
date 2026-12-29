import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import { DialogPage } from "../../shared/DialogPage";
import { handClasses } from "../study/domain";
import { tr } from "./studio-scene";
import { profileExample } from "./range-studio-profile";
import type { StudioData } from "./studio-session";
import { decodeHuSnapshot, huRate, nodeAt } from "./hu-reference";
import { emptyHuDraft, huSeedSizes, seedHuDraft } from "./hu-reference-draft";
import {
  bestMoveChanged,
  compareHuDraft,
  compareMatchedHands,
  lineAmounts,
  matchGame,
  sameHuRate,
  studioHuSelection,
  type DraftComparison,
} from "./hu-reference-compare";
import type {
  HuAction,
  HuDecision,
  HuDepth,
  HuGame,
  HuMove,
  HuSnapshot,
  HuSource,
} from "./hu-reference-types";
import published100 from "./hu-data/published-100.json?url";
import published20 from "./hu-data/published-20.json?url";
import single100 from "./hu-data/single-100.json?url";
import single50 from "./hu-data/single-50.json?url";
import single20 from "./hu-data/single-20.json?url";
import license from "./hu-data/ashen-LICENSE.txt?raw";
import pins from "./hu-data/pins.json";
import riverCase from "./hu-data/river-case.json";
import s from "./HuReference.module.css";

const assets: Record<HuSource, Partial<Record<HuDepth, string>>> = {
  published: { 20: published20, 100: published100 },
  single: { 20: single20, 50: single50, 100: single100 },
};
const seats = ["BTN/SB", "BB"];
const title = () => tr("HU 翻前对照", "HU preflop comparison");
const pct = (x: number | null, places = 2) => {
  if (x === null) return "—";
  if (x === 0 || x === 1) return x * 100 + "%";
  const rounded = Number((x * 100).toFixed(places));
  if (rounded >= 100) return ">" + (100 - 10 ** -places).toFixed(places) + "%";
  if (!rounded) return "<" + (10 ** -places).toFixed(places) + "%";
  return rounded + "%";
};
const reachText = (p: number) =>
  p > 0 && p < 1e-5 ? (p * 100).toExponential(2) + "%" : pct(p, 4);
const bb = (v: number) =>
  Math.abs(v) > 0 && Math.abs(v) < 0.001
    ? v < 0
      ? ">−0.001"
      : "<0.001"
    : v.toFixed(3);
function word(move: HuMove, path: HuMove[], depth: number) {
  if (move === "jam") return tr("全下 ", "Jam ") + depth;
  if (move === "fold") return tr("弃牌", "Fold");
  if (move === "limp") return tr("平跟入池", "Limp");
  if (move === "check") return tr("过牌", "Check");
  if (move === "call") return tr("跟注", "Call");
  const raises = path.filter((a) => typeof a === "number").length;
  return (
    (!raises
      ? path.length
        ? tr("隔离加注至 ", "Isolate to ")
        : tr("开池至 ", "Open to ")
      : raises === 1
        ? "3-bet · "
        : "4-bet · ") + move
  );
}
const defaultMove = (g: HuGame, depth: number) =>
  g.sizes?.open ?? (depth === 20 ? 3 : 2);

type Seed = (draft: StudioData) => boolean;
type StudyTarget = { line?: StudioData; onSeed?: Seed };

export function HuReferenceButton({
  line,
  disabled,
  onToggle,
  onSeed,
}: StudyTarget & {
  disabled?: boolean;
  onToggle?: (open: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const toggle = (v: boolean) => {
    setOpen(v);
    onToggle?.(v);
  };
  const start: Seed | undefined =
    line && onSeed && emptyHuDraft(line)
      ? (draft) => {
          if (!onSeed(draft)) return false;
          toggle(false);
          return true;
        }
      : undefined;
  return (
    <>
      <button
        type="button"
        disabled={disabled && !open}
        onClick={() => toggle(true)}
        title={
          start
            ? tr(
                "查看公开表，或确认用单尺度模型填写空白草稿",
                "View public tables or confirm a single-size model for your empty draft",
              )
            : tr(
                "查看公开表与单尺度模型，不会改写范围",
                "Read-only public tables and single-size models",
              )
        }
      >
        {title()}
      </button>
      {open && (
        <HuViewer line={line} onSeed={start} close={() => toggle(false)} />
      )}
    </>
  );
}
function HuViewer({
  line,
  close,
  onSeed,
}: StudyTarget & { close: () => void }) {
  const stack = line && lineAmounts(line).stack;
  const [depth, setDepth] = useState<HuDepth>(
    stack === 20 || stack === 50 ? stack : 100,
  );
  const [model, setModel] = useState<HuSource>("published");
  const [revision, retry] = useState(0);
  return (
    <DialogPage title={title()} onBack={close} className={s.dialog}>
      <header className={s.head}>
        <div>
          <h2>{title()}</h2>
          <span>
            {onSeed && model === "single"
              ? tr("离线 · 研究模型", "Offline · study model")
              : tr("离线 · 只读", "Offline · read only")}
          </span>
        </div>
        <button
          type="button"
          onClick={close}
          aria-label={tr("关闭 HU 对照", "Close HU comparison")}
        >
          {tr("关闭", "Close")} ×
        </button>
      </header>
      <div className={s.body}>
        <div className={s.bar}>
          <div
            className={s.segment}
            role="group"
            aria-label={tr("对照来源", "Comparison source")}
          >
            <button
              type="button"
              aria-pressed={model === "published"}
              onClick={() => setModel("published")}
            >
              {tr("公开表 · ashen", "Public · ashen")}
            </button>
            <button
              type="button"
              aria-pressed={model === "single"}
              onClick={() => setModel("single")}
            >
              {tr("单尺度模型", "Single-size model")}
            </button>
          </div>
          <div
            className={s.segment}
            role="group"
            aria-label={tr("双方初始筹码", "Starting stacks")}
          >
            {([100, 50, 20] as const).map((d) => (
              <button
                key={d}
                type="button"
                aria-pressed={depth === d}
                onClick={() => setDepth(d)}
              >
                {d} bb
              </button>
            ))}
          </div>
          <span className={s.terms}>
            {tr(
              "单挑 · 0.5 / 1 bb · 无前注、无抽水 · 金额均为加注至 bb",
              "HU · 0.5 / 1 bb · No ante or rake · Raises to bb",
            )}
          </span>
        </div>
        <p className={s.scope}>
          {model === "published"
            ? tr(
                "可平跟入池，多尺度，普通 4-bet 后仅弃或跟。",
                "Limp and multiple sizes allowed. Fold or call after a 4-bet.",
              )
            : tr(
                "独立求解，不可平跟入池，4-bet 后允许全下。",
                "Independent solution. No limp. The BB may shove over a 4-bet.",
              )}{" "}
          {tr(
            "翻后强制过牌至摊牌，EV 为模型估计，不用于评分。",
            "Postflop play is a forced checkdown. EV is a model estimate. No grading.",
          )}
        </p>
        {assets[model][depth] ? (
          <Receipt
            key={model + depth + "-" + revision}
            line={line}
            onSeed={onSeed}
            model={model}
            depth={depth}
            retry={() => retry((x) => x + 1)}
          />
        ) : (
          <div className={s.unavailable} role="status">
            <h3>{tr("50 bb 缺少公开表", "No public 50 bb table")}</h3>
            <p>
              {tr(
                "未用其他深度代替。可查看 50 bb 单尺度模型，行动菜单与公开表不同。",
                "No other depth was substituted. The 50 bb single-size model uses a different action menu.",
              )}
            </p>
            <button type="button" onClick={() => setModel("single")}>
              {tr("查看 50 bb 单尺度模型", "View 50 bb single-size model")}
            </button>
          </div>
        )}
      </div>
    </DialogPage>
  );
}
function Receipt({
  line,
  onSeed,
  model,
  depth,
  retry,
}: StudyTarget & {
  model: HuSource;
  depth: HuDepth;
  retry: () => void;
}) {
  const [file, setFile] = useState<HuSnapshot>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    void (async () => {
      const response = await fetch(assets[model][depth]!, {
        signal: abort.signal,
        mode: "same-origin",
        redirect: "error",
      });
      if (!response.ok) throw Error("hu-asset");
      const snapshot = await decodeHuSnapshot(
        await response.text(),
        model,
        depth,
      );
      if (!abort.signal.aborted) setFile(snapshot);
    })().catch(() => {
      if (!abort.signal.aborted) setFailed(true);
    });
    return () => abort.abort();
  }, [model, depth]);
  if (failed)
    return (
      <div role="alert" className={s.unavailable}>
        <p>
          {tr(
            "此版本的数据缺失或校验失败，未改用其他来源。",
            "Missing or unverified comparison data. No other source was loaded.",
          )}
        </p>
        <button type="button" onClick={retry}>
          {tr("重新校验", "Retry verification")}
        </button>
      </div>
    );
  if (!file)
    return (
      <p role="status">{tr("正在核对内置数据…", "Verifying local data…")}</p>
    );
  return <Explorer line={line} file={file} onSeed={onSeed} />;
}

function exampleFor(game: HuGame, depth: HuDepth): StudioData | undefined {
  if (!game.sizes) return;
  const { open, three, four } = game.sizes;
  const sizes = {
    open: String(open),
    three: String(three),
    four: String(four),
    stack: String(depth),
  };
  return {
    slot: "open",
    sizes,
    anchors: {},
    ranges: profileExample(undefined, sizes),
  };
}
function Explorer({ file, line, onSeed }: StudyTarget & { file: HuSnapshot }) {
  const { depth, model } = file;
  const targeted = line && matchGame(line, file);
  const [game, setGame] = useState(
    targeted ?? file.games.find((g) => g.sizes?.open === 2.5) ?? file.games[0],
  );
  const [path, setPath] = useState<HuMove[]>([]);
  const [move, setMove] = useState<HuMove>(() => defaultMove(game, depth));
  const [hand, pick] = useState(0);
  const [demo, setDemo] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const detail = useRef<HTMLDivElement>(null);
  const jumpToHand = (index: number) => {
    pick(index);
    // In a narrow study drawer the entire matrix precedes the EV card.
    // Jump links should reveal the answer without taking keyboard focus.
    requestAnimationFrame(() =>
      detail.current?.scrollIntoView({ block: "start", inline: "nearest" }),
    );
  };
  const example = useMemo(
    () => (demo ? exampleFor(game, depth) : undefined),
    [demo, game, depth],
  );
  const comparison = example ?? line;
  const node = nodeAt(game, path)!;
  const action = node.actions.find((a) => a.move === move)!;
  const child = nodeAt(game, [...path, move]);
  const nextPossible =
    typeof move === "number" || move === "jam" || move === "limp";
  const stats = huRate(node, action);
  const hasCase =
    model === "single" &&
    depth === 100 &&
    game.sizes?.open === 2.5 &&
    riverCase.upstream === pins["single-100"];
  const showCase =
    hasCase &&
    path.length === 1 &&
    path[0] === 2.5 &&
    file.hands[hand] === riverCase.hand &&
    move === "call";
  const draft = useMemo(
    () =>
      comparison
        ? compareHuDraft(comparison, file, game, node, move)
        : undefined,
    [comparison, file, game, node, move],
  );
  const focus = line && targeted && studioHuSelection(line);
  const available =
    focus &&
    targeted &&
    nodeAt(targeted, focus.path)?.actions.some((a) => a.move === focus.move);
  const caption = word(move, path, depth);
  const navigate = (next: HuMove[]) => {
    const entry = nodeAt(game, next);
    if (!entry) return;
    setPath(next);
    setMove(
      !next.length
        ? defaultMove(game, depth)
        : (entry.actions.find((a) => a.move === "call")?.move ??
            entry.actions[0].move),
    );
  };
  function keys(e: KeyboardEvent<HTMLDivElement>) {
    const dir: Record<string, number> = {
      ArrowUp: -13,
      ArrowDown: 13,
      ArrowLeft: -1,
      ArrowRight: 1,
      Home: -hand,
      End: 168 - hand,
    };
    if (!Object.hasOwn(dir, e.key)) return;
    e.preventDefault();
    const next = Math.max(0, Math.min(hand + dir[e.key], 168));
    pick(next);
    ref.current
      ?.querySelectorAll("button")
      [next]?.focus({ preventScroll: true });
  }
  return (
    <>
      <div className={s.controls}>
        {game.sizes && (
          <label>
            {tr("开池 / 3-bet / 4-bet 至", "Open / 3-bet / 4-bet to")}
            <select
              aria-label={tr("单尺度行动线", "Single-size line")}
              value={game.sizes.open}
              onChange={(e) => {
                const g = file.games.find(
                  (x) => x.sizes?.open === Number(e.target.value),
                )!;
                setGame(g);
                setPath([]);
                setMove(defaultMove(g, depth));
              }}
            >
              {file.games.map((g) => (
                <option key={g.sizes!.open} value={g.sizes!.open}>
                  {g.sizes!.open} → {g.sizes!.three} → {g.sizes!.four} bb
                </option>
              ))}
            </select>
          </label>
        )}
        {line && (
          <button
            type="button"
            disabled={!available}
            onClick={() => {
              if (targeted && focus && available) {
                setDemo(false);
                setGame(targeted);
                setPath(focus.path);
                setMove(focus.move);
              }
            }}
          >
            {tr("定位当前草稿动作", "Find draft action")}
          </button>
        )}
        {game.sizes && (
          <button
            type="button"
            aria-pressed={demo}
            onClick={() => setDemo(!demo)}
          >
            {tr("对照同尺度启发式示例", "Compare heuristic example")}
          </button>
        )}
        {hasCase && (
          <button
            type="button"
            aria-pressed={showCase}
            onClick={() => {
              navigate([2.5]);
              jumpToHand(file.hands.indexOf(riverCase.hand));
            }}
          >
            {tr("42o · 河牌反例", "42o · River example")}
          </button>
        )}
        {model === "published" && (
          <small>
            {tr(
              "2.5 bb 开池未收录。2 和 3 bb 开池可沿树查看到底。",
              "No 2.5 bb open. All continuations are available for 2 and 3 bb opens.",
            )}
            {onSeed &&
              tr(
                " 空白草稿可从单尺度模型起步。",
                " An empty draft can start from a single-size model.",
              )}
          </small>
        )}
      </div>
      {onSeed && line && game.sizes && !demo && (
        <StartDraft
          key={game.sizes.open}
          file={file}
          game={game}
          line={line}
          onSeed={onSeed}
        />
      )}
      <div
        className={s.trail}
        role="group"
        aria-label={tr("已选公开行动", "Selected public actions")}
      >
        <button type="button" onClick={() => navigate([])}>
          {tr("起点", "Start")}
        </button>
        {path.map((m, i) => (
          <button
            type="button"
            key={i}
            onClick={() => navigate(path.slice(0, i + 1))}
          >
            {seats[i % 2]} · {word(m, path.slice(0, i), depth)}
          </button>
        ))}
        <strong>
          {seats[path.length % 2]} {tr("行动", "to act")}
        </strong>
        <span>
          {tr("节点到达", "Node reach")} <b>{reachText(node.reach)}</b>
        </span>
      </div>
      <div
        className={s.actions}
        role="group"
        aria-label={tr("选择矩阵动作", "Matrix action")}
      >
        {node.actions.map((a) => (
          <button
            type="button"
            key={a.move}
            aria-pressed={a === action}
            onClick={() => setMove(a.move)}
          >
            <span>{word(a.move, path, depth)}</span>
            <strong>{pct(huRate(node, a).joint)}</strong>
          </button>
        ))}
      </div>
      <section className={s.workspace}>
        <div className={s.map}>
          <div className={s.subhead}>
            <h3>
              {caption} · {tr("逐手频率", "By hand")}
            </h3>
            {child ? (
              <button
                type="button"
                className={s.next}
                onClick={() => navigate(child.path)}
              >
                {tr("查看下一决策", "Next decision")} →
              </button>
            ) : (
              <small>
                {nextPossible
                  ? tr("后续未收录", "Continuation not included")
                  : tr("此动作结束决策", "Terminal action")}
              </small>
            )}
          </div>
          <div
            ref={ref}
            className={s.matrix}
            onKeyDown={keys}
            role="group"
            aria-label={tr("169 类手牌", "169 starting hands")}
          >
            {file.hands.map((label, i) => {
              const frequency = action.probability[i];
              const alert = node.actions.some(
                (a) =>
                  a.second && Math.abs(a.second[i] - a.probability[i]) >= 0.1,
              );
              return (
                <button
                  type="button"
                  key={label}
                  aria-pressed={hand === i}
                  tabIndex={hand === i ? 0 : -1}
                  aria-label={
                    label +
                    " · " +
                    caption +
                    " " +
                    pct(frequency) +
                    (alert ? tr(" · 换种子敏感", " · Seed sensitive") : "")
                  }
                  style={
                    {
                      "--mix": (frequency * 100).toFixed(2) + "%",
                    } as CSSProperties
                  }
                  onFocus={() => pick(i)}
                  onClick={() => pick(i)}
                >
                  <b>
                    {label}
                    {alert && <sup>!</sup>}
                  </b>
                  <span>{pct(frequency, 0)}</span>
                </button>
              );
            })}
          </div>
          <small>
            {tr(
              "颜色越深，该手选择此动作越多。方向键逐格查看。",
              "Darker cells play the selected action more often. Use the arrow keys.",
            )}
            {model === "single" &&
              tr(
                " ! 换种子后任一动作相差至少 10 个百分点。",
                " ! An action changed by at least 10 pp across seeds.",
              )}
          </small>
        </div>
        <div className={s.detail} ref={detail}>
          <div className={s.summary}>
            <span>
              {tr("节点动作频率", "Conditional frequency")}{" "}
              <b>{pct(stats.joint)}</b>
            </span>
            <span>
              {tr("仅按本席权重", "Own reach only")} <b>{pct(stats.own)}</b>
            </span>
            <span>
              {tr("全牌覆盖", "Deck coverage")} <b>{pct(stats.coverage, 3)}</b>
            </span>
          </div>
          <div className={s.subhead}>
            <h3>
              {file.hands[hand]}{" "}
              <small>× {handClasses[hand].combos.length}</small>
            </h3>
            <span>
              {tr("本席先前动作", "Own prior")} {reachText(node.own[hand])}
            </span>
            <span>
              {tr("节点内占比", "Node share")} {reachText(node.share[hand])}
            </span>
          </div>
          {node.reach < 1e-4 && (
            <p role="status" className={s.warn}>
              {tr(
                "此节点到达不足 0.01%，局部策略可能很不稳定。",
                "Below 0.01% node reach. Local policy may be unstable.",
              )}
            </p>
          )}
          {node.reach >= 1e-4 && node.reach * node.share[hand] < 1e-6 && (
            <p className={s.warn}>
              {tr(
                "此手与节点同时出现的概率不足百万分之一。",
                "This hand at this node occurs less than once per million deals.",
              )}
            </p>
          )}
          {bestMoveChanged(node, hand) && (
            <p className={s.warn} role="status">
              {tr(
                "复算后最高 EV 动作改变。这个差值受摊牌权益估计影响，不宜据此判错。",
                "The top EV action changed on recheck. This gap is sensitive to the equity estimate and cannot establish a mistake.",
              )}
            </p>
          )}
          <ValueTable
            actions={node.actions}
            hand={hand}
            path={path}
            depth={depth}
            move={move}
            select={setMove}
          />
          <p className={s.hint}>
            {tr(
              "EV 为发盲注前起算的净收益，差值为最高 EV 减该动作 EV。复算固定策略，仅换摊牌权益。",
              "EV is net from before blinds. Gap = highest EV minus action EV. Recheck keeps strategies fixed and changes showdown equities.",
            )}
          </p>
          {showCase && (
            <RiverCase
              gap={
                action.netBb[hand] -
                node.actions.find((a) => a.move === "fold")!.netBb[hand]
              }
            />
          )}
          {draft && (
            <DraftPanel
              demo={!!example}
              draft={draft}
              label={file.hands[hand]}
              hand={hand}
              caption={caption}
              node={node}
              move={move}
              pick={jumpToHand}
            />
          )}
          <details className={s.sources}>
            <summary>
              {tr("来源、假设与误差", "Source, assumptions and error")}
            </summary>
            <p>
              {tr(
                "这是随应用提供的离线研究表。范围工作室示例按启发式生成，HU 候选树需单独安装。练习使用独立的标准策略，缺包时不会用这里的数据替代。",
                "These are bundled study tables. Range Studio examples use heuristics. HU candidates require a separate installation. Practice uses its own standard policies and never falls back to these tables.",
              )}
            </p>
            <p>
              {tr(
                "节点动作频率按双方此前行动和实体牌阻断加权。仅按本席权重时分母是该席上游组合数。全牌覆盖用该动作的累计组合数除以 1,326，与工作室左侧口径相同。",
                "Conditional frequency includes both players’ earlier actions and blockers. Own reach divides by the acting seat’s prior mass. Deck coverage divides the action’s cumulative mass by 1,326, as on the Studio rail.",
              )}
            </p>
            <p>
              {tr("单节点改动收益", "One-decision gain")}{" "}
              {node.localGainBb.toPrecision(4)} bb ·{" "}
              {tr("全树 NashConv", "Full-tree NashConv")}{" "}
              {game.nashConvBb.toPrecision(4)} bb · {tr("复算后", "Rechecked")}{" "}
              {game.revaluedNashConvBb.toPrecision(4)} bb
            </p>
            <p>
              {tr(
                "NashConv 是双方分别改用完整最佳反应的收益增量之和，只描述当前受限模型。未验证普通翻后博弈的精度。",
                "NashConv sums both players’ best-response gains in this restricted model. Accuracy in games with postflop betting is unknown.",
              )}
            </p>
            {model === "published" ? (
              <>
                <p>
                  {tr(
                    "ashen · 25,000 轮公开策略。动作 EV 由本地复算，原表未提供收敛证明。复算列采用两组实体牌抽样均值。",
                    "ashen · 25,000 iterations. Locally computed action EV, no convergence certificate supplied. Recheck uses the mean of two physical samples.",
                  )}
                </p>
                <p>
                  {tr(
                    "原表的摊牌权益存在误差。例如 K2s 对 K4o，原表为 50.706%，穷举公共牌和合法花色后为 49.386%。",
                    "The source showdown equities have errors. For K2s vs K4o the table gives 50.706%. Exhaustive boards and legal suit combinations give 49.386%.",
                  )}
                </p>
                <code>
                  cRITlamb/poker_solver @
                  f78f1b2bc338dd8cbb5226ecb8398bbdb3635676
                </code>
                <code>SHA-256 · {file.reference}</code>
                <details>
                  <summary>MIT · © 2026 ashen</summary>
                  <pre>{license}</pre>
                </details>
              </>
            ) : (
              <>
                <p>
                  {tr(
                    "每对不同牌类分别抽样 65,536 次。两组独立种子，各求解 4,096 轮 RM+。复算列用第二组权益，换种子列用另一次求解的频率。",
                    "65,536 samples per distinct matchup, two seeds and 4,096 RM+ steps each. Recheck uses the second equity table. Seed 2 shows the independently solved frequencies.",
                  )}
                </p>
                <code>{file.reference}</code>
              </>
            )}
          </details>
        </div>
      </section>
    </>
  );
}

function ValueTable({
  actions,
  hand,
  path,
  depth,
  move,
  select,
}: {
  actions: HuAction[];
  hand: number;
  path: HuMove[];
  depth: number;
  move: HuMove;
  select: (move: HuMove) => void;
}) {
  const top = Math.max(...actions.map((a) => a.netBb[hand]));
  const alt = !!actions[0].second;
  return (
    <table
      className={s.values}
      aria-label={tr("逐手动作净收益", "Action values for this hand")}
    >
      <thead>
        <tr>
          <th>{tr("动作", "Action")}</th>
          <th>{tr("频率", "Freq.")}</th>
          <th>EV · bb</th>
          <th>{tr("差值", "Gap")}</th>
          <th>{tr("复算", "Recheck")}</th>
          {alt && <th>{tr("换种子", "Seed 2")}</th>}
        </tr>
      </thead>
      <tbody>
        {actions.map((a) => (
          <tr key={a.move} data-selected={move === a.move}>
            <td>
              <button type="button" onClick={() => select(a.move)}>
                {word(a.move, path, depth)}
              </button>
            </td>
            <td>{pct(a.probability[hand])}</td>
            <td>{bb(a.netBb[hand])}</td>
            <td>{bb(top - a.netBb[hand])}</td>
            <td>{bb(a.revaluedBb[hand])}</td>
            {a.second && (
              <td
                data-alert={
                  Math.abs(a.second[hand] - a.probability[hand]) >= 0.1
                }
              >
                {pct(a.second[hand])}
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
function DraftPanel({
  draft,
  demo,
  label,
  hand,
  caption,
  node,
  move,
  pick,
}: {
  draft: DraftComparison;
  demo: boolean;
  label: string;
  hand: number;
  caption: string;
  node: HuDecision;
  move: HuMove;
  pick: (hand: number) => void;
}) {
  const probability = node.actions.find((a) => a.move === move)!.probability[
    hand
  ];
  const matched = useMemo(
    () =>
      draft.status === "ok"
        ? compareMatchedHands(draft, node, move)
        : undefined,
    [draft, node, move],
  );
  const pp = (v: number) => {
    const value = sameHuRate(v) ? 0 : Math.abs(v) * 100;
    return (
      (value && value < 0.005 ? "<0.01" : value.toFixed(2)) +
      tr(" 个百分点", " pp")
    );
  };
  const reasons = {
    table: tr(
      "仅能核对原生单挑，六人盲位战不适用。",
      "Native HU only. A six-max blind battle is a different game.",
    ),
    empty: tr(
      "未填写此动作或上游范围，未当作零频率。",
      "No draft for this action or its parent. No zero inferred.",
    ),
    invalid: tr(
      "草稿权重无效，未比较。",
      "Invalid draft weights. No comparison.",
    ),
    incompatible: tr(
      "草稿双方没有兼容私牌，条件频率无定义。",
      "No compatible private cards. Conditional rate undefined.",
    ),
    depth: tr(
      "草稿与当前深度不同，未做近似匹配。",
      "The draft depth does not match. No nearest-depth fallback.",
    ),
    amount: tr(
      "当前草稿金额或前序行动不匹配。此处只展示独立对照。",
      "Draft amounts or prior actions differ. Only the reference is shown.",
    ),
    uncovered: tr("当前动作未覆盖。", "Action not covered."),
    other: tr(
      "草稿未单独保存此动作，未分配部分包含其他选择。",
      "This action is not separately stored. Unassigned weight can include other options.",
    ),
  };
  const actual = draft.status === "ok" ? draft.byHand[hand] : null;
  return (
    <section className={s.draft}>
      <h4>
        {demo
          ? tr("同尺度启发式示例", "Heuristic example")
          : tr("当前 HU 草稿", "Current HU draft")}{" "}
        · {caption}
      </h4>
      {draft.status !== "ok" ? (
        <p>{reasons[draft.status]}</p>
      ) : (
        <>
          <div className={s.summary}>
            <span>
              {tr("节点到达", "Node reach")} <b>{reachText(draft.reach)}</b>
            </span>
            <span>
              {tr("动作频率", "Action rate")} <b>{pct(draft.frequency)}</b>
            </span>
            <span>
              {tr("全牌覆盖", "Deck coverage")} <b>{pct(draft.coverage, 3)}</b>
            </span>
          </div>
          <p>
            {tr("仅按本席权重", "Own reach only")} <b>{pct(draft.own)}</b> ·{" "}
            {label} <b>{pct(actual)}</b> ·{" "}
            {actual === null
              ? tr("此手未到达", "Hand not reached")
              : sameHuRate(actual - probability)
                ? tr("与对照一致", "Matches reference")
                : (actual > probability
                    ? tr("高于对照 ", "Above reference by ")
                    : tr("低于对照 ", "Below reference by ")) +
                  pp(actual - probability)}
          </p>
          <p>
            {tr(
              "双方各用自己的上游。此处比较同名动作，不评价对错。",
              "Each line uses its own prior ranges. Comparing a shared action does not grade it.",
            )}
          </p>
          {demo && (
            <p>
              {tr(
                "启发式示例沿用原有教学参数。同尺度下可与六人桌小盲示例重合，未按 HU 均衡校准。",
                "The heuristic uses legacy teaching settings. At identical sizes it can match a six-max SB example. It has no HU equilibrium calibration.",
              )}
            </p>
          )}
          {matched && (
            <details className={s.disagreements}>
              <summary>
                {tr("按共同牌类查看差异", "Compare shared hands")} ·{" "}
                {pp(matched.meanAbsolute)}
              </summary>
              <p>
                {tr("共同牌类覆盖对照的 ", "Shared hands cover ")}
                <b>{pct(matched.support)}</b>
                {tr(
                  "。按对照的牌类占比重算，当前动作频率为 ",
                  " of reference reach. Weighted by reference hand shares, this action is ",
                )}
                <b>{pct(matched.user)}</b>
                {tr("，对照为 ", " vs ")}
                <b>{pct(matched.model)}</b>
                {tr(
                  "。标题为逐手绝对频差的加权均值。",
                  ". The summary is the weighted mean absolute gap.",
                )}
              </p>
              {matched.rows.length > 0 && (
                <>
                  <p>
                    {tr(
                      "按占比乘绝对频差排序，选牌查看 EV。",
                      "Ranked by share × absolute gap. Select a hand to see EV.",
                    )}
                  </p>
                  <div>
                    {matched.rows.slice(0, 5).map(({ index, delta }) => (
                      <button
                        key={index}
                        type="button"
                        aria-pressed={index === hand}
                        onClick={() => pick(index)}
                      >
                        {handClasses[index].label} {delta > 0 ? "↑" : "↓"}{" "}
                        {pp(delta)}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </details>
          )}
        </>
      )}
    </section>
  );
}

function StartDraft({
  file,
  game,
  line,
  onSeed,
}: {
  file: HuSnapshot;
  game: HuGame;
  line: StudioData;
  onSeed: Seed;
}) {
  const [confirm, setConfirm] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!huSeedSizes(line, file, game))
    return (
      <p className={s.scope}>
        {tr(
          "已填写的金额与本模型不同，仅可查看。",
          "Entered amounts differ. This model is view-only.",
        )}
      </p>
    );
  const { open, three, four } = game.sizes!;
  const amounts =
    file.depth + " bb · " + [open, three, four].join(" → ") + " bb";
  if (failed)
    return (
      <p className={s.warn} role="alert">
        {tr(
          "本地草稿已变化或无法写入，请重开工作室后再试。未替换范围。",
          "The local draft changed or cannot be written. Reopen the studio and try again. Ranges were not replaced.",
        )}
      </p>
    );
  if (!confirm)
    return (
      <div className={s.controls}>
        <button type="button" onClick={() => setConfirm(true)}>
          {tr(
            "用单尺度模型填写空白草稿",
            "Start an empty draft from this model",
          )}
        </button>
        <small>
          {tr(
            "仅填入范围和金额，需再次确认。",
            "Ranges and amounts only. Confirmation required.",
          )}
        </small>
      </div>
    );
  function apply() {
    try {
      if (onSeed(seedHuDraft(line, file, game))) return;
    } catch {
      /* Keep the original line if projection fails. */
    }
    setFailed(true);
  }
  return (
    <section
      className={s.start}
      aria-label={tr("确认填写空白草稿", "Confirm model draft")}
    >
      <strong>HU · {amounts}</strong>
      <p>
        {tr(
          "按第一组求解结果填入开池、双方跟注和再加注的六个范围。BB 面对 4-bet 的剩余份额包括弃牌和全下。省略全下分支，不复制 EV 或练习策略。",
          "Use six ranges from the first solution. BB’s remaining weight facing a 4-bet includes folds and shoves. The shove branch, EV and practice policies are excluded.",
        )}
      </p>
      <p>
        {tr(
          "无平跟入池，翻后强制过牌。只作研究起点。写入本机空白草稿，可撤销范围，金额保留。",
          "No limp. Forced checkdown. For study only. Saves to this empty local draft. Undo restores the ranges and leaves the amounts.",
        )}
      </p>
      <div className={s.controls}>
        <button type="button" onClick={apply}>
          {tr("确认填入六个范围", "Confirm six ranges")}
        </button>
        <button type="button" onClick={() => setConfirm(false)}>
          {tr("取消", "Cancel")}
        </button>
      </div>
    </section>
  );
}

function RiverCase({ gap }: { gap: number }) {
  const [a, b] = riverCase.samples;
  return (
    <section
      className={s.caseStudy}
      aria-label={tr("42o 对照实验", "42o experiment")}
    >
      <h4>{tr("如果河牌可以下注", "What if the river allows a bet?")}</h4>
      <p>
        {tr(
          "强制摊牌时，BB 跟注比弃牌高 ",
          "At forced showdown, BB calling beats folding by ",
        )}
        <b>{bb(gap)} bb</b>
        {tr(
          "。固定翻前策略，只让按钮河牌多一个半池下注选项。BB 面对下注时取最佳应对。",
          " in this model. Hold preflop play fixed and let the button bet half pot on the river. BB responds optimally to that betting strategy.",
        )}
      </p>
      <p>
        {tr(
          "两组同牌面对照中，跟注相对弃牌的收益分别变化 ",
          "In two paired samples the change in call EV relative to folding was ",
        )}
        <b>
          {bb(a.change)} / {bb(b.change)} bb
        </b>
        {tr(
          "。未重算翻前，不能据此判错。",
          ". Preflop was not re-solved. No grading.",
        )}
      </p>
      <details>
        <summary>
          {tr("查看配对估计与标准误", "Paired estimates and standard errors")}
        </summary>
        <p>
          {tr(
            "另抽公共牌，分别估计跟注减弃牌的净收益。每行从强制摊牌到允许下注，括号内是配对差值的标准误。",
            "Fresh boards. Each row shows call minus fold, from checkdown to a river betting option. Parentheses show the standard error of the paired change.",
          )}
        </p>
        {riverCase.samples.map((v) => (
          <p key={v.seed}>
            {v.boards} {tr("牌面", "boards")} · {v.rounds} {tr("轮", "steps")} ·{" "}
            {bb(v.check)} → {bb(v.option)} bb ({v.se.toFixed(4)} bb)
          </p>
        ))}
      </details>
    </section>
  );
}
