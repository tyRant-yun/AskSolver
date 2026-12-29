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
import { weightedCombos } from "./range-builder-model";
import { rangeText } from "./range-text";
import { tr } from "./studio-scene";
import type { StudioData } from "./studio-session";
import {
  referenceRun,
  sixNodes,
  type SixAction,
  type SixNodeId,
  type SixPacket,
} from "./sixmax-study-model";
import {
  exportSixStudy,
  loadSixStudy,
  lookupSixStudy,
  matchingSixNode,
  sixActionWeights,
  sixByteLimit,
  sixDigest,
  sixRequest,
} from "./sixmax-study";
import shell from "./RangeStudio.module.css";
import s from "./SixmaxStudy.module.css";

const names = (): Record<SixNodeId, string> => ({
  "btn-open": tr("BTN 首入", "BTN first in"),
  "bb-vs-open": tr("BB 对开池", "BB vs open"),
  "btn-vs-three": tr("BTN 对 3-bet", "BTN vs 3-bet"),
  "bb-vs-four": tr("BB 对 4-bet", "BB vs 4-bet"),
  "btn-vs-jam": tr("BTN 对全下", "BTN vs shove"),
});
const actionName = (a: SixAction) =>
  a === "fold"
    ? tr("弃牌", "Fold")
    : a === "call"
      ? tr("跟注", "Call")
      : a === "raise-to-10000"
        ? tr("全下至 100 bb", "All-in to 100 bb")
        : tr("加注至 ", "Raise to ") + Number(a.slice(9)) / 100 + " bb";
const pct = (v: number | null, precision = 2) => {
  if (v === null) return "—";
  const value = Number((100 * v).toFixed(precision));
  if (!value && v > 0) return "<" + 10 ** -precision + "%";
  if (value === 100 && v < 1) return ">" + (100 - 10 ** -precision) + "%";
  return value + "%";
};
const count = (n: number) => n.toLocaleString("en-US");
const paths = () => [
  "UTG · HJ · CO → " + tr("弃牌", "fold"),
  "BTN 2.5 → SB " + tr("弃牌", "fold"),
  "BB 10",
  "BTN 24",
  "BB 100",
];
function download(name: string, text: string) {
  const url = URL.createObjectURL(
    new Blob([text], {
      type: name.endsWith(".json")
        ? "application/json"
        : "text/plain;charset=utf-8",
    }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function errorText(error: unknown) {
  const reason = error instanceof Error ? error.message : "";
  switch (reason) {
    case "six-size":
      return tr("文件超过 256 KiB。", "File exceeds 256 KiB.");
    case "six-model":
      return tr(
        "桌型、筹码、抽水或模型版本不匹配。",
        "Table, stack, rake or model version mismatch.",
      );
    case "six-tree":
      return tr(
        "位置、行动线或加注尺度不匹配。",
        "Seat, history or sizing mismatch.",
      );
    case "six-hands":
    case "six-policy":
    case "six-coverage":
      return tr(
        "牌类、条件权重或样本覆盖不一致。",
        "Hand classes, conditional weights or coverage failed validation.",
      );
    case "six-integrity":
      return tr(
        "文件未通过本版摘要校验。请使用原始导出文件。",
        "The file digest does not match this release. Use an unmodified export.",
      );
    default:
      return tr(
        "无法读取六人参考包。请检查来源及文件格式。",
        "Cannot read the six-seat reference. Check the source and format.",
      );
  }
}
type Props = {
  line: Pick<StudioData, "pair" | "sizes" | "slot">;
  close: () => void;
};

export function SixmaxStudy({ line, close }: Props) {
  const [packet, setPacket] = useState<SixPacket>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [imported, setImported] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const issue = useRef<HTMLParagraphElement>(null);
  const job = useRef(0);
  const title = tr("六人预解库", "Six-max library");
  useEffect(() => {
    if (error) issue.current?.scrollIntoView({ block: "nearest" });
  }, [error]);
  async function read(file?: File) {
    const ticket = ++job.current;
    setBusy(true);
    setError("");
    try {
      if (file && file.size > sixByteLimit) throw Error("six-size");
      const text = file
        ? await file.text()
        : (await import("./sixmax-100-checkdown-v1.json?raw")).default;
      const next = await loadSixStudy(text);
      if (ticket === job.current) {
        setPacket(next);
        setImported(!!file);
      }
    } catch (e) {
      if (ticket === job.current) setError(errorText(e));
    } finally {
      if (ticket === job.current) setBusy(false);
    }
  }
  useEffect(() => {
    void read();
    return () => {
      job.current++;
    };
  }, []);
  return (
    <DialogPage
      title={title}
      onBack={close}
      className={shell.root + " " + s.dialog}
    >
      <header className={s.head}>
        <div>
          <div className={s.heading}>
            <h2>{title}</h2>
            <strong>
              {tr("实验 · 仅翻前", "Experimental · Preflop only")}
            </strong>
          </div>
          <p>
            100 bb · SB 0.5 / BB 1 ·{" "}
            {tr(
              "无前注、无抽水 · 翻后强制过牌至摊牌",
              "No ante or rake · Forced checkdown after the flop",
            )}
          </p>
        </div>
        <button type="button" onClick={close}>
          {tr("返回范围", "Back to ranges")}
        </button>
      </header>
      <section className={s.body}>
        {error && (
          <p role="alert" ref={issue} className={s.error}>
            {error}{" "}
            {packet && tr("已保留原参考。", "Existing reference retained.")}
          </p>
        )}
        {packet ? (
          <NodePanel packet={packet} line={line} />
        ) : busy ? (
          <p role="status">{tr("读取并核对数据…", "Verifying data…")}</p>
        ) : (
          <button onClick={() => void read()}>
            {tr("重新加载内置库", "Reload bundled library")}
          </button>
        )}
      </section>
      <footer className={s.footer}>
        <small role="status">
          {busy
            ? tr("正在校验…", "Verifying…")
            : packet
              ? (imported
                  ? tr("已校验导入包", "Verified import")
                  : tr("已校验内置包", "Verified bundle")) +
                " · SHA-256 " +
                sixDigest.slice(0, 12)
              : tr("无可用数据", "No usable data")}
        </small>
        <input
          hidden
          type="file"
          ref={picker}
          accept=".json"
          aria-label={tr("六人参考包文件", "Six-max package file")}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void read(file);
          }}
        />
        <button
          type="button"
          disabled={busy}
          onClick={() => picker.current?.click()}
        >
          {tr("导入参考包", "Import package")}
        </button>
        <button
          type="button"
          disabled={busy || !packet}
          onClick={() =>
            packet &&
            download(
              "AskSolver-6max-100bb-checkdown-v1.json",
              exportSixStudy(packet),
            )
          }
        >
          {tr("导出参考包", "Export package")}
        </button>
      </footer>
    </DialogPage>
  );
}

function NodePanel({
  line,
  packet,
}: Omit<Props, "close"> & { packet: SixPacket }) {
  const match = matchingSixNode(line);
  const about = useRef<HTMLDetailsElement>(null);
  const [id, setId] = useState<SixNodeId>(match ?? "btn-open");
  const [selected, setSelected] = useState(0);
  const [index, setIndex] = useState(1);
  const request = useMemo(() => sixRequest(id), [id]);
  const data = useMemo(
    () => lookupSixStudy(packet, request),
    [packet, request],
  );
  const action = data.actions[index];
  const weights = useMemo(
    () => sixActionWeights(packet, request, action),
    [packet, request, action],
  );
  const hand = data.rows[selected],
    step = sixNodes.findIndex((n) => n.id === id);
  const navigate = (next: SixNodeId) => {
    setIndex(1);
    setId(next);
  };
  const scope = tr(
    "过牌到底会改变跟注价值。无挤压加注，只有单挑可 4-bet。未验证收敛，不用于实战建议或评分。",
    "Checkdowns alter call values. No squeezes. Heads-up 4-bets only. Convergence unverified. No advice or grading.",
  );
  function move(e: KeyboardEvent<HTMLButtonElement>, n: number) {
    const d: Record<string, number> = {
      ArrowUp: -13,
      ArrowDown: 13,
      ArrowLeft: -1,
      ArrowRight: 1,
    };
    if (!Object.hasOwn(d, e.key)) return;
    e.preventDefault();
    const next = n + d[e.key];
    if (next < 0 || next >= 169) return;
    setSelected(next);
    e.currentTarget.parentElement
      ?.querySelector<HTMLButtonElement>('[data-idx="' + next + '"]')
      ?.focus();
  }
  return (
    <>
      <div className={s.scope}>
        <p>
          {match
            ? tr(
                "位置和尺寸可定位，不代入当前手工范围。",
                "Matched seats and sizes only. Manual ranges are excluded.",
              )
            : tr(
                "当前桌型、位置或尺寸不匹配。只浏览独立样本，不套用到当前行动线。",
                "Table, seats or sizes do not match. Browsing the standalone example only.",
              )}
        </p>
        <button
          onClick={() => {
            if (!about.current) return;
            about.current.open = true;
            about.current
              .querySelector("summary")
              ?.focus({ preventScroll: true });
            about.current.scrollIntoView({ block: "nearest" });
          }}
        >
          {tr("来源与复算", "Source and checks")}
        </button>
        {match && (
          <button disabled={match === id} onClick={() => navigate(match)}>
            {tr("定位当前节点", "Find current node")}
          </button>
        )}
      </div>
      <nav aria-label={tr("六人预解节点", "Six-max nodes")} className={s.nav}>
        {sixNodes.map((spec, i) => (
          <button
            key={spec.id}
            aria-pressed={spec.id === id}
            onClick={() => navigate(spec.id)}
          >
            <span>{i + 1}</span>
            {names()[spec.id]}
          </button>
        ))}
      </nav>
      <div className={s.trail}>
        <span>
          {paths()
            .slice(0, step + 1)
            .join(" → ")}{" "}
          → <b>{data.actor}</b>
        </span>
        <span>
          {tr("节点到达约", "Est. node reach")} <b>{pct(data.reach, 4)}</b>
        </span>
      </div>
      <div className={s.main}>
        <div className={s.chart}>
          <div className={s.caption}>
            <b>
              {data.actor} · {actionName(action)}
            </b>
            <small>
              {tr(
                "牌类内频率 · 深色更高 · 已采到",
                "Action by hand · darker is higher · observed",
              )}{" "}
              {data.observed}/169
              {data.observed < 169 && tr(" · — 未采到", " · — unobserved")}
              {data.rows.some((row) => row.sparse) &&
                tr(" · * 回放少于 64 手", " · * under 64 deals")}
              {data.rows.some((row) => row.variationPP !== null) &&
                tr(" · ! 换种子差异大", " · ! seed sensitive")}
            </small>
          </div>
          <div
            className={s.grid}
            role="group"
            aria-label={tr("六人预解牌类", "Six-max hands")}
          >
            {data.rows.map((row, h) => {
              const v = row.policy?.[index] ?? null;
              return (
                <button
                  type="button"
                  key={row.hand}
                  data-idx={h}
                  data-absent={v === null || undefined}
                  data-sparse={row.sparse || undefined}
                  data-sensitive={row.variationPP !== null || undefined}
                  aria-label={
                    row.hand +
                    " " +
                    actionName(action) +
                    " " +
                    pct(v, 3) +
                    (row.sparse ? tr(" · 样本较少", " · Sparse") : "") +
                    (row.variationPP !== null
                      ? tr(" · 换种子差异大", " · Seed sensitive")
                      : "")
                  }
                  aria-pressed={selected === h}
                  title={row.hand + " · " + pct(v, 4) + " · n=" + row.samples}
                  tabIndex={selected === h ? 0 : -1}
                  onClick={() => setSelected(h)}
                  onKeyDown={(e) => move(e, h)}
                  style={
                    { "--intensity": (v ?? 0) * 64 + "%" } as CSSProperties
                  }
                >
                  <b>
                    {row.hand}
                    {row.sparse && "*"}
                    {row.variationPP !== null && "!"}
                  </b>
                  <span>{pct(v, 0)}</span>
                </button>
              );
            })}
          </div>
        </div>
        <section className={s.details}>
          <h3>{tr("节点内动作", "Actions at this node")}</h3>
          <small>
            {tr(
              "按六席兼容发牌加权。SE 只表示回放抽样误差，不能衡量策略精度。",
              "Weighted by compatible deals. SE measures replay sampling error only. Strategy uncertainty is separate.",
            )}
          </small>
          <div className={s.mixes}>
            {data.mixes.map(({ action: a, frequency, se }, j) => (
              <button
                key={a}
                aria-pressed={j === index}
                onClick={() => setIndex(j)}
              >
                <span>{actionName(a)}</span>
                <b>{pct(frequency, 2)}</b>
                <small>SE {pct(se, 3)}</small>
                <i style={{ width: 100 * frequency + "%" }} />
              </button>
            ))}
          </div>
          <div className={s.hand}>
            <h3>
              {hand.hand}{" "}
              <small>
                · {handClasses[selected].combos.length}{" "}
                {tr("种花色组合", "suit combos")}
              </small>
            </h3>
            <dl>
              <dt>{tr("己方此前行动概率", "Prior own actions")}</dt>
              <dd>{pct(hand.ownReach, 4)}</dd>
              <dt>{tr("本牌类占节点", "Hand share at node")}</dt>
              <dd>{pct(hand.probability, 4)}</dd>
              {data.actions.map((a, i) => (
                <div key={a}>
                  <dt>{actionName(a)}</dt>
                  <dd>{pct(hand.policy?.[i] ?? null, 4)}</dd>
                </div>
              ))}
            </dl>
            {hand.variationPP !== null && (
              <p className={s.variation}>
                {tr(
                  "两次求解的单个动作最大差异为 ",
                  "Largest action change across runs was ",
                )}
                {hand.variationPP}
                {tr(" 个百分点", " percentage points")}
              </p>
            )}
            <small>
              {tr("兼容样本", "Compatible deals")} {count(hand.samples)} /{" "}
              {count(data.count)}
              {hand.samples === 0
                ? tr(" · 未采到，不推断", " · Unobserved")
                : hand.sparse
                  ? tr(" · 样本较少", " · Sparse")
                  : ""}
            </small>
          </div>
          <p className={s.limit}>{scope}</p>
          <button
            className={s.export}
            onClick={() =>
              download(
                "6max-checkdown-" + id + "-" + action + "-percent.txt",
                rangeText(weights),
              )
            }
          >
            {tr("导出己方权重", "Export seat weights")} · {actionName(action)} ·{" "}
            {Number(weightedCombos(weights).toFixed(3))} {tr("组", "combos")}
          </button>
          <small>
            <b>
              {tr("只按己方", "Seat only")}{" "}
              {pct(data.mixes[index].seatFrequency)} ·{" "}
              {tr("六席兼容", "Six seats")} {pct(data.mixes[index].frequency)}
            </b>
            <br />
            {tr(
              "文本为己方此前行动 × 所选动作的百分比。含回放未采到的低频策略，仅此座位，不含其他五席阻断。",
              "Percent per combo = prior own actions × selected action. Includes rare policies missed in replay. Excludes other seats’ blockers.",
            )}
          </small>
        </section>
      </div>
      <details ref={about} className={s.about}>
        <summary>
          {tr("来源、覆盖与复算方法", "Source, coverage and reproduction")} ·{" "}
          {data.observed}/169 · {tr("六席阻断", "Six-seat blockers")}
        </summary>
        <p>
          {tr(
            "六个座位都参与求解。开池至 2.5 bb，首个跟注前可加注至 10 bb。面对 3-bet 可冷跟，单挑可加注至 24 bb，再加注只允许全下。翻后不下注，不可用作完整现金桌建议或练习评分。",
            "All six seats act. Open to 2.5 bb, 3-bet to 10 before a flat. Cold calls allowed, 4-bet to 24 heads-up, then all-in only. No postflop betting. Unsuitable for full cash-game advice or grading.",
          )}
        </p>
        <p>
          {tr(
            "按每席此前行动概率抽取实体牌，包括已弃牌座位。撞牌则整手重抽。节点到达率以全部合法发牌为分母，动作和牌类占比以到达该节点的兼容样本为分母。SE 只衡量回放抽样误差，不能表示策略误差。",
            "Deals use prior actions of all seats including folds. Reject the entire deal on collision. Reach is relative to all legal deals. Actions and hands condition on compatible deals at this node. SE measures replay sampling only, not strategy error.",
          )}
        </p>
        <p>
          {tr("线性 CFR · 训练手数", "Linear CFR · Training deals")}{" "}
          {count(referenceRun.batchSize * referenceRun.batches)} ×{" "}
          {referenceRun.boardsPerDeal} {tr("组牌面", "boards")} ·{" "}
          {tr("每节点提议", "Proposals per node")} {count(data.trials)} ·{" "}
          {tr("到达率 SE", "Reach SE")} {pct(data.reachSE, 5)}
        </p>
        <p>
          {tr(
            "固定六人训练得到的前三席弃牌、BTN 开池与 SB 弃牌策略，再按这五席的行动概率细化 BB 起的子树。条件矩阵保留四席弃牌阻断。子树的误差不能代表全局精度。",
            "UTG, HJ and CO folds, BTN open and SB fold are fixed from six-seat training. The BB continuation uses their action weights and all four folded hands as blockers. Subgame error cannot establish full-game accuracy.",
          )}{" "}
          {tr("细化手数", "Refinement deals")}{" "}
          {count(referenceRun.refinementDeals)} · RM+{" "}
          {count(referenceRun.refinementSteps)} {tr("轮", "steps")}
        </p>
        <p>
          {tr(
            "! 表示两组独立种子下，该牌类各采到至少 64 手，且至少一个动作相差 10 个百分点或更多。没有标记也不能证明稳定。",
            "! marks a change of at least 10 percentage points in any action across two independent runs with at least 64 observations in each. Unmarked hands are not guaranteed stable.",
          )}
        </p>
        <p>
          {packet.model.source} · {packet.model.license} ·{" "}
          {tr(
            "仅接收本版本原始包。",
            "Original package for this version only.",
          )}
        </p>
        <code>SHA-256 {sixDigest}</code>
      </details>
    </>
  );
}
