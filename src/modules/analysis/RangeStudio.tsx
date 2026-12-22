import { StudioPositionPresets } from "./StudioPositionPresets";
import { StudioLineImport } from "./StudioLineImport";
import { prepareCallFit, prepareTuning } from "./studio-adjustment";
import { useWorkspaceFit } from "./studio-workspace-fit";
import { ScrubSlider } from "../../shared/ScrubSlider";
import { useMemo, useState, useEffect, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useProductAppearance } from "../../app/product-appearance";
import { ProductNav } from "../play/ProductNav";
import type { RangeWeights } from "../study/domain";
import type { StudyDraft } from "./study-templates";
import { RangeInput } from "./RangeInput";
import { amount } from "./RangeBuilderControls";
import { generateRange, weightedCombos } from "./range-builder-model";
import {
  capacity,
  editSlot,
  prepareInterpolation,
  type Ranges,
  type Slot,
} from "./studio-line";
import {
  blankStudio,
  coverage,
  lines,
  lineKeys,
  parseStudio,
  readStudioFile,
  slots,
  sixSeats,
  type SixSeat,
  type Pair,
  pairKey,
  lastPairKey,
  readPair,
  positionNames,
  tableFor,
  describeLine,
  path,
  transfer,
  type StudioData,
} from "./studio-session";
import {
  foldedBlinds,
  preflopSeatRoles,
  readPreflopTableContext,
} from "./preflop-table-context";
import s from "./RangeStudio.module.css";

const noBoard: string[] = [];
const packKey = "riverline.rangeStudio.imported.v1";
function readLibrary() {
  try {
    const text = sessionStorage.getItem(packKey);
    if (text) return readStudioFile(text);
  } catch {
    // The selected line is restored independently from its local draft.
  }
  return undefined;
}
function restore(pair?: Pair) {
  try {
    const saved = localStorage.getItem(pairKey(pair));
    const data = saved ? parseStudio(saved) : blankStudio(pair);
    if (pairKey(data.pair) !== pairKey(pair)) throw Error();
    return { data: { ...data, slot: "open" as const }, broken: false };
  } catch {
    return { data: blankStudio(pair), broken: true };
  }
}
function lastPair() {
  try {
    return readPair(localStorage.getItem(lastPairKey));
  } catch {
    return undefined;
  }
}
function initialPair(text: string | undefined): Pair | undefined {
  if (text === undefined) return lastPair();
  const context = readPreflopTableContext(text);
  if (!context || context.table === "hu") return;
  const seats = sixSeats.filter((s) => context.seats.includes(s));
  return [seats[0], seats[1]];
}
const groups: Slot[][] = [
  ["open"],
  ["call", "three"],
  ["defend", "four"],
  ["last"],
];
const percent = (v: number) => amount(v, 2) + "%";
const other: Partial<Record<Slot, Slot>> = {
  three: "call",
  call: "three",
  defend: "four",
  four: "defend",
};
function summary(data: StudioData) {
  try {
    return { draft: transfer(data, slots[data.slot][1]), error: "" };
  } catch (e) {
    return {
      draft: undefined,
      error: e instanceof Error ? e.message : "请检查范围与金额",
    };
  }
}
export type StudioRangeSetup = Pick<
  StudyDraft,
  "oop" | "ip" | "preflopSource" | "preflopTableContext"
>;

export function RangeStudio({
  configuration,
}: {
  configuration?: {
    tableContext: string;
    onClose: () => void;
    onLeave: () => void;
    onApply: (ranges: StudioRangeSetup) => void;
  };
}) {
  const { coral, night } = useProductAppearance();
  const picker = useRef<HTMLInputElement>(null);
  const returnButton = useRef<HTMLButtonElement>(null);
  const fitGuide = useRef<HTMLDialogElement>(null);
  const [fitRequest, setFitRequest] = useState(0);
  const [isPreview, setPreview] = useState(false);
  const [incoming, setIncoming] = useState<StudioData[]>();
  const [library, setLibrary] = useState<StudioData[] | undefined>(readLibrary);
  const navigate = useNavigate();
  useEffect(() => {
    returnButton.current?.focus();
  }, []);
  const [start] = useState(() =>
    restore(initialPair(configuration?.tableContext)),
  );
  const [broken, setBroken] = useState(start.broken);
  const lastSix = useRef<Pair>(start.data.pair ?? ["BTN", "BB"]);
  const [data, setData] = useState(start.data);
  const [saveIssue, setSaveIssue] = useState("");
  const [redistribute, setRedistribute] = useState(false),
    [mixed, setMixed] = useState(false);
  const [past, setPast] = useState<Ranges[]>([]),
    [future, setFuture] = useState<Ranges[]>([]);
  const [note, setNote] = useState(""),
    [anchorTarget, setAnchorTarget] = useState<number>();
  const { ranges: r, sizes, slot } = data;
  const [action, end] = slots[slot];
  const { pair } = data;
  const names = positionNames(pair),
    seat = names[slot];
  const context = tableFor(pair, end);
  const roles = preflopSeatRoles(context);
  const roleName = (p: string) => (p === "BTN/SB" ? "SB" : p);
  const blocked = isPreview || anchorTarget !== undefined || !!incoming;
  function replaceLine(next: StudioData, invalid = false) {
    setFitRequest(0);
    setData({ ...next, slot: "open" });
    setPast([]);
    setFuture([]);
    setMixed(false);
    setBroken(invalid);
    setSaveIssue("");
    setIncoming(undefined);
    setAnchorTarget(undefined);
    setRedistribute(false);
    setNote("");
    if (next.pair) lastSix.current = next.pair;
  }
  function switchPair(pair?: Pair) {
    const next = restore(pair);
    replaceLine(next.data, next.broken);
  }
  const weights = r[slot],
    sibling = other[slot];
  const anchors = data.anchors[slot] ?? [];
  const limit = useMemo(
    () => capacity(r, slot, redistribute),
    [r, slot, redistribute],
  );
  const { draft, error } = useMemo(() => summary(data), [data]);
  const workspace = useWorkspaceFit(data);
  const fitSlot =
    slot === "open"
      ? "call"
      : slot === "three"
        ? "defend"
        : slot === "four"
          ? "last"
          : slot;
  const packFit = useMemo(
    () =>
      !redistribute
        ? prepareCallFit(library, {
            pair,
            reference: data.reference,
            sizes,
            slot: fitSlot,
          })
        : undefined,
    [redistribute, library, pair, data.reference, sizes, fitSlot],
  );
  const fit =
    packFit ??
    (!redistribute && fitSlot === "call" ? workspace.fit : undefined);
  const fitReason =
    !pair || pair[1] !== "BB" || Number(sizes.stack) !== 100
      ? "请选择六人桌、100 bb，并将应对位置设为 BB。"
      : redistribute
        ? "请先关闭「允许重分配」，再预览跟注拟合。"
        : fit
          ? "将按其他开池位的 " +
            fit.samples +
            " 条行动线预览。应用前不会更改范围。"
          : workspace.loading && fitSlot === "call"
            ? "正在读取工作区的跟注和 3-bet 预设…"
            : workspace.failed && fitSlot === "call"
              ? "工作区预设读取失败。请检查本机服务或导入行动线包。"
              : data.reference === "工作区位置预设" && fitSlot === "call"
                ? "需匹配开池和 3-bet 尺度，且至少有三个其他开池位对 BB 的同源跟注和 3-bet 预设。"
                : "请导入同来源的 100 bb 六人桌范围包并使用原尺度。需有至少三个其他开池位对 BB 的完整样本。";
  const tune = useMemo(
    () => (isPreview ? prepareTuning(weights, limit) : undefined),
    [isPreview, weights, limit],
  );
  const base =
    slot === "last"
      ? r.three
      : slot === "four" || slot === "defend"
        ? r.open
        : undefined;
  const parent = base ? weightedCombos(base) : 1326;
  const call =
    slot === "open"
      ? {}
      : slot === "last"
        ? r.last
        : slot === "three" || slot === "call"
          ? r.call
          : r.defend;
  const raise =
    slot === "open"
      ? r.open
      : slot === "last"
        ? {}
        : slot === "three" || slot === "call"
          ? r.three
          : r.four;
  const callPct = parent ? (100 * weightedCombos(call)) / parent : 0,
    raisePct = parent ? (100 * weightedCombos(raise)) / parent : 0;
  const onLine = path[slot];
  const upstream = useMemo(() => capacity(r, slot, true), [r, slot]);
  const constrain = (w: RangeWeights) => {
    const out: RangeWeights = {};
    for (const c of Object.keys(w)) out[c] = Math.min(w[c], limit[c] ?? 0);
    return out;
  };
  useEffect(() => {
    if (broken) return;
    try {
      localStorage.setItem(pairKey(data.pair), JSON.stringify(data));
      if (data.pair)
        localStorage.setItem(lastPairKey, JSON.stringify(data.pair));
      else localStorage.removeItem(lastPairKey);
      setSaveIssue("");
    } catch {
      setSaveIssue("浏览器存储不可用，当前更改未保存");
    }
  }, [data, broken]);
  function select(key: Slot, previewFit = false) {
    // A pending workspace read can finish with the guide open on this very slot.
    setFitRequest(previewFit ? fitRequest + 1 : 0);
    setData({ ...data, slot: key });
    if (previewFit) setMixed(false);
    setAnchorTarget(undefined);
    setRedistribute(false);
    setNote("");
  }
  function edit(desired: RangeWeights) {
    const next = editSlot(r, slot, desired, redistribute);
    const clipped = weightedCombos(desired) - weightedCombos(next[slot]);
    const changed = lineKeys.filter(
      (k) =>
        k !== slot &&
        Math.abs(weightedCombos(r[k]) - weightedCombos(next[k])) > 1e-7,
    );
    setNote(
      [
        clipped > 1e-7 ? "已按上限扣除 " + amount(clipped) + " 组" : "",
        changed.length
          ? "联动调整 " +
            changed.map((k) => names[k] + " " + slots[k][0]).join("、")
          : "",
      ]
        .filter(Boolean)
        .join(" · "),
    );
    if (
      JSON.stringify(next[slot]) === JSON.stringify(weights) &&
      !changed.length
    )
      return;
    setData({ ...data, ranges: next });
    setPast([...past.slice(-49), r]);
    setFuture([]);
    setAnchorTarget(undefined);
  }
  function travel(redo: boolean) {
    const entries = redo ? future : past;
    const next = entries.at(-1);
    if (!next) return;
    if (redo) {
      setPast([...past, r]);
      setFuture(entries.slice(0, -1));
    } else {
      setFuture([...future, r]);
      setPast(entries.slice(0, -1));
    }
    setData({ ...data, ranges: next });
    setNote((redo ? "已重做" : "已撤销") + " · 全行动线");
    setAnchorTarget(undefined);
  }
  function saveAnchors(next: RangeWeights[]) {
    setData({ ...data, anchors: { ...data.anchors, [slot]: next } });
    setAnchorTarget(undefined);
  }
  const first = coverage(anchors[0] ?? {}),
    last = coverage(anchors.at(-1) ?? {});
  const target =
    anchorTarget ?? Math.max(first, Math.min(last, coverage(weights)));
  const interpolate = useMemo(
    () => (anchors.length >= 2 ? prepareInterpolation(anchors) : undefined),
    [anchors],
  );
  const anchorPreview =
    anchorTarget == null ? undefined : interpolate?.(target);
  function backup() {
    const blob = new Blob(
      [
        JSON.stringify({
          format: pair ? "riverline-6max-line/1" : "riverline-hu-line/1",
          data,
        }),
      ],
      { type: "application/json" },
    );
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download =
      "Riverline-" +
      (pair ? "6max-" + pair.join("-") : "HU") +
      "-" +
      sizes.stack +
      "bb.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  async function readLine(file: File) {
    try {
      if (file.size > 4 * 1024 * 1024) throw Error();
      setIncoming(readStudioFile(await file.text()));
      setNote("");
    } catch {
      setNote("行动线文件无效或大于 4 MiB，原范围已保留");
    }
  }
  const actionText = (k: Slot) =>
    slots[k][0] +
    (k === "three" || k === "open" || k === "four"
      ? " " + (sizes[k] || "—")
      : "");
  return (
    <div
      className={s.root}
      data-hu-visual={coral && !night ? "day" : "matte"}
      data-four-color
    >
      <ProductNav
        onOpenStudy={configuration?.onClose}
        onLeaveStudy={configuration?.onLeave}
      />
      <main className={s.studio}>
        <header className={s.top}>
          <div className={s.configurationTitle}>
            {configuration ? (
              <button type="button" ref={returnButton} onClick={configuration.onClose}>
                返回局面与双方范围
              </button>
            ) : (
              <Link to="/solver/real?new=1">局面与双方范围</Link>
            )}
            <h1>Range Studio</h1>
          </div>
          <div className={s.segment} role="group" aria-label="翻前桌型">
            <button
              disabled={blocked}
              aria-pressed={!pair}
              onClick={() => {
                if (pair) switchPair();
              }}
            >
              HU
            </button>
            <button
              disabled={blocked}
              aria-pressed={!!pair}
              onClick={() => {
                if (!pair) switchPair(lastSix.current);
              }}
            >
              六人桌
            </button>
          </div>
          {pair ? (
            <div className={s.positions}>
              <label>
                开池
                <select
                  aria-label="开池位置"
                  disabled={blocked}
                  value={pair[0]}
                  onChange={(e) => {
                    const next = e.target.value as SixSeat;
                    switchPair([
                      next,
                      sixSeats.indexOf(next) < sixSeats.indexOf(pair[1])
                        ? pair[1]
                        : "BB",
                    ]);
                  }}
                >
                  {sixSeats.slice(0, -1).map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
              <label>
                应对
                <select
                  aria-label="应对位置"
                  disabled={blocked}
                  value={pair[1]}
                  onChange={(e) =>
                    switchPair([pair[0], e.target.value as SixSeat])
                  }
                >
                  {sixSeats.slice(sixSeats.indexOf(pair[0]) + 1).map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
            </div>
          ) : (
            <span>SB 为按钮位 · 0.5 / 1 bb</span>
          )}
          {(
            [
              ["stack", "初始筹码"],
              ["open", "开池至"],
              ["three", "3-bet 至"],
              ["four", "4-bet 至"],
            ] as const
          ).map(([key, label]) => (
            <label key={key}>
              {label}
              <input
                aria-label={label}
                inputMode="decimal"
                maxLength={12}
                onFocus={(e) => e.target.select()}
                value={sizes[key]}
                onChange={(e) =>
                  setData({
                    ...data,
                    sizes: { ...sizes, [key]: e.target.value },
                  })
                }
              />
            </label>
          ))}
          <small>bb</small>
          <span className={s.push} role="status">
            {!broken && !saveIssue && (
              <svg viewBox="0 0 20 20" aria-hidden="true">
                <circle cx="10" cy="10" r="8" />
                <path d="m6.5 10 2.4 2.4 4.7-5" />
              </svg>
            )}
            {broken
              ? "本机草稿无法读取，未覆盖"
              : saveIssue || "本浏览器自动保存"}
          </span>
        </header>
        <div className={s.layout}>
          <aside className={s.rail}>
            <div className={s.head}>
              <b>翻前行动线</b>
              <small>全牌覆盖</small>
            </div>
            {pair && (
              <div
                className={s.seatOrder}
                title="按翻前顺序排列，仅两席进入翻后"
                aria-label="翻前顺序"
              >
                {sixSeats.map((pos) => (
                  <span
                    key={pos}
                    data-live={pair.includes(pos)}
                    title={
                      pos +
                      (pair.includes(pos)
                        ? pos === pair[0]
                          ? " 开池"
                          : " 应对"
                        : " 弃牌")
                    }
                  >
                    {pos}
                  </span>
                ))}
              </div>
            )}
            <div className={s.branches}>
              {groups
                .slice(
                  0,
                  onLine.includes("four")
                    ? 4
                    : onLine.includes("three")
                      ? 3
                      : 2,
                )
                .map(([first, ...rest], i) => (
                  <div className={s.branch} key={first}>
                    <div className={s.turn}>
                      <b>{names[first]}</b>
                      {
                        [
                          "首入",
                          "面对开池 " + sizes.open,
                          "面对 3-bet " + sizes.three,
                          "面对 4-bet " + sizes.four,
                        ][i]
                      }
                    </div>
                    {[first, ...rest].map((k) => (
                      <button
                        key={k}
                        aria-label={
                          names[k] +
                          " " +
                          actionText(k) +
                          " " +
                          percent(coverage(r[k])) +
                          (k === "last"
                            ? " 面对 4-bet"
                            : k === "call"
                              ? " 面对开池"
                              : k === "defend"
                                ? " 面对 3-bet"
                                : "")
                        }
                        className={s.node}
                        data-call={
                          k === "call" || k === "defend" || k === "last"
                        }
                        data-path={onLine.includes(k)}
                        disabled={blocked}
                        aria-pressed={slot === k}
                        onClick={() => select(k)}
                      >
                        <strong>{actionText(k)}</strong>
                        <b>{percent(coverage(r[k]))}</b>
                        <i aria-hidden="true">
                          <i style={{ width: coverage(r[k]) + "%" }} />
                        </i>
                      </button>
                    ))}
                  </div>
                ))}
            </div>
            {pair && lineKeys.every((k) => Object.keys(r[k]).length === 0) && (
              <div className={s.suggest}>
                <StudioPositionPresets
                  key={JSON.stringify([
                    pair,
                    sizes.stack,
                    sizes.open,
                    sizes.three,
                  ])}
                  pair={pair}
                  sizes={sizes}
                  disabled={blocked}
                  onApply={(ranges) => {
                    setPast([...past.slice(-49), r]);
                    setFuture([]);
                    setData({
                      ...data,
                      ranges,
                      slot: "open",
                      reference: "工作区位置预设",
                    });
                    setNote("已载入匹配的工作区预设，其他动作留空 · 可撤销");
                  }}
                />
              </div>
            )}
            <div className={s.order}>
              <small>翻后顺序</small>
              <b>{roleName(roles.oop)}</b> → <b>{roleName(roles.ip)}</b>
            </div>
            <div className={s.files}>
              <input
                hidden
                type="file"
                accept=".json"
                ref={picker}
                aria-label="行动线文件"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) void readLine(f);
                }}
              />
              <button
                disabled={blocked}
                onClick={() => picker.current?.click()}
              >
                <svg aria-hidden="true" viewBox="0 0 20 20">
                  <path d="M3 13v3h14v-3M10 2v10m-4-4 4 4 4-4" />
                </svg>
                导入行动线
              </button>
              <button title="保存全部节点与锚点为 JSON" onClick={backup}>
                <svg aria-hidden="true" viewBox="0 0 20 20">
                  <path d="M3 13v3h14v-3M10 12V2m-4 4 4-4 4 4" />
                </svg>
                导出行动线
              </button>
            </div>
            <dialog
              ref={fitGuide}
              className={s.importDialog}
              aria-labelledby="fit-guide-title"
            >
              <h2 id="fit-guide-title">跟注拟合</h2>
              {slot !== fitSlot && (
                <p>
                  当前是 {seat} {actionText(slot)}
                  。用「生成范围」微调当前权重。拟合只用于跟注。
                </p>
              )}
              <p role="status">{fitReason}</p>
              <footer>
                <button onClick={() => fitGuide.current?.close()}>关闭</button>
                {fit ? (
                  <button
                    onClick={() => {
                      fitGuide.current?.close();
                      select(fitSlot, true);
                    }}
                  >
                    预览 {names[fitSlot]}{" "}
                    {fitSlot === "call"
                      ? "跟开池"
                      : fitSlot === "defend"
                        ? "跟 3-bet"
                        : "跟 4-bet"}
                  </button>
                ) : (
                  !redistribute &&
                  !workspace.loading && (
                    <button
                      onClick={() => {
                        fitGuide.current?.close();
                        picker.current?.click();
                      }}
                    >
                      导入范围包
                    </button>
                  )
                )}
              </footer>
            </dialog>
            {library && (
              <div className={s.suggest}>
                <button disabled={blocked} onClick={() => setIncoming(library)}>
                  切换导入的行动线 · {library.length}
                </button>
              </div>
            )}
            {incoming && (
              <StudioLineImport
                lines={incoming}
                initial={
                  incoming.find((x) => pairKey(x.pair) === pairKey(pair)) ??
                  incoming[0]
                }
                onClose={() => setIncoming(undefined)}
                onApply={(line) => {
                  replaceLine(line);
                  setNote("已导入行动线与锚点");
                  if (incoming.length > 1 && incoming !== library) {
                    setLibrary(incoming);
                    try {
                      sessionStorage.removeItem(packKey);
                      sessionStorage.setItem(
                        packKey,
                        JSON.stringify({
                          format: "riverline-lines/1",
                          lines: incoming,
                        }),
                      );
                    } catch {
                      setNote("已导入所选行动线，刷新后需重新选择范围包");
                    }
                  }
                }}
              />
            )}
            <fieldset className={s.anchor} disabled={isPreview}>
              <div className={s.head}>
                <b>覆盖率锚点</b>
                <button
                  disabled={
                    anchors.length >= 12 ||
                    anchors.some(
                      (v) =>
                        Math.abs(coverage(v) - coverage(weights)) < 0.000001,
                    )
                  }
                  onClick={() =>
                    saveAnchors(
                      [...anchors, weights].sort(
                        (a, b) => coverage(a) - coverage(b),
                      ),
                    )
                  }
                >
                  ＋ 记录当前
                </button>
              </div>
              <small>
                {seat} {action} ·{" "}
                {anchors.length < 2 ? "两个锚点可插值" : "按覆盖率插值"}
              </small>
              <div className={s.chips}>
                {anchors.map((w, i) => (
                  <span key={i}>
                    <button title="应用锚点" onClick={() => edit(w)}>
                      {percent(coverage(w))}
                    </button>
                    <button
                      aria-label={"删除锚点 " + (i + 1)}
                      onClick={() =>
                        saveAnchors(anchors.filter((a) => a !== w))
                      }
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
              {interpolate && (
                <>
                  <ScrubSlider
                    aria-label="锚点覆盖率"
                    min={first}
                    max={last}
                    step="any"
                    value={target}
                    onValue={setAnchorTarget}
                  />
                  <button onClick={() => edit(interpolate(target))}>
                    应用插值 {percent(target)}
                  </button>
                  {anchorPreview && (
                    <button onClick={() => setAnchorTarget(undefined)}>
                      取消
                    </button>
                  )}
                </>
              )}
            </fieldset>
          </aside>
          <section className={s.surface}>
            <div className={s.title}>
              <h2>
                {seat} · {actionText(slot)}
              </h2>
              <div className={s.segment}>
                <button
                  disabled={isPreview}
                  aria-pressed={!mixed}
                  onClick={() => setMixed(false)}
                >
                  当前范围
                </button>
                <button
                  disabled={isPreview}
                  aria-pressed={mixed}
                  onClick={() => setMixed(true)}
                >
                  动作分布
                </button>
              </div>
              {sibling && (
                <label title="允许当前动作从同节点的另一动作转入份额，下游超额会一并收缩">
                  <input
                    type="checkbox"
                    checked={redistribute}
                    onChange={(e) => setRedistribute(e.target.checked)}
                  />
                  允许重分配
                </label>
              )}
              <div className={s.push}>
                {pair &&
                !Object.keys(call).length &&
                !Object.keys(raise).length ? (
                  "尚未设置该节点范围"
                ) : parent > 0 ? (
                  <>
                    {slot !== "open" && (
                      <span
                        style={
                          { "--dot": "var(--mix-call)" } as React.CSSProperties
                        }
                      >
                        跟注 <b>{percent(callPct)}</b>
                      </span>
                    )}
                    {slot !== "last" && (
                      <span
                        style={
                          { "--dot": "var(--mix-raise)" } as React.CSSProperties
                        }
                      >
                        加注 <b>{percent(raisePct)}</b>
                      </span>
                    )}
                    <span
                      style={
                        { "--dot": "var(--mix-fold)" } as React.CSSProperties
                      }
                    >
                      {data.reference ? "其余" : "弃牌"}{" "}
                      <b>{percent(Math.max(0, 100 - callPct - raisePct))}</b>
                    </span>
                  </>
                ) : (
                  "上游为空"
                )}
              </div>
            </div>
            <div
              className={s.canvas}
              data-call={
                slot === "call" || slot === "defend" || slot === "last"
              }
              data-node={slot}
            >
              <fieldset disabled={!!anchorPreview || !!incoming}>
                <RangeInput
                  key={pairKey(pair) + slot + fitRequest}
                  inline
                  label={seat + " " + action}
                  weights={weights}
                  board={noBoard}
                  onChange={edit}
                  maxCombos={1326}
                  studio={{
                    anchorPreview: anchorPreview && constrain(anchorPreview),
                    onPreviewChange: setPreview,
                    mix:
                      mixed && !anchorPreview
                        ? { call, raise, base, partial: !!data.reference }
                        : undefined,
                    undo: past.length ? () => travel(false) : undefined,
                    redo: future.length ? () => travel(true) : undefined,
                    constrain,
                    maximum: coverage(limit),
                    startFit: fitRequest > 0,
                    showFitHelp: () => fitGuide.current?.showModal(),
                    fitCount:
                      pair?.[1] === "BB" &&
                      (slot === "call" || slot === "defend" || slot === "last")
                        ? (fit?.samples ?? 0)
                        : undefined,
                    generate: ({ shape, upper, lower }) => {
                      if (shape === "tune") {
                        if (!tune) throw Error("微调需要当前范围");
                        return tune(Number(upper));
                      }
                      if (shape === "fit") {
                        if (!fit)
                          throw Error(
                            "请恢复导入尺度并关闭重分配，或选择其他生成方式",
                          );
                        return fit.allocate(limit, Number(upper));
                      }
                      return generateRange(
                        shape,
                        Number(upper),
                        shape === "band" ? upstream : weights,
                        Number(lower),
                      );
                    },
                    generatorHint:
                      "已限制在可用份额内 · 应用后下游超额部分同步收缩，可撤销",
                  }}
                />
              </fieldset>
            </div>
            <div className={s.status} role="status">
              {isPreview
                ? "请先应用或取消生成预览，再进入翻后研究"
                : anchorPreview
                  ? "正在预览锚点插值 · 请应用或取消"
                  : note ||
                    (pair && !Object.keys(weights).length
                      ? "该动作尚无范围，可手工编辑、生成或导入预设"
                      : data.reference
                        ? "参考 " + data.reference + " · 其余含弃牌及未建模动作"
                        : "模拟范围 · 非 GTO　　动作占比按本席到达量计算")}
              <span>
                可分配上限 {percent(coverage(limit))} · 加权{" "}
                {amount(weightedCombos(limit))} 组
              </span>
            </div>
          </section>
        </div>
        <footer className={s.footer}>
          <div>
            <b>{lines[end]}底池</b>
            <span title={describeLine(data, end, true)}>
              {describeLine(data, end)}
            </span>
            {foldedBlinds(context) > 0 && (
              <small>含弃牌盲注 {foldedBlinds(context)} bb</small>
            )}
          </div>
          {draft ? (
            <div className={s.push}>
              <span>
                底池 <b>{draft.pot} bb</b>
              </span>
              <span>
                有效后手 <b>{draft.stack} bb</b>
              </span>
            </div>
          ) : (
            <span role="alert" className={s.push}>
              {error}
            </span>
          )}
          {configuration && (
            <button
              className={s.primary}
              type="button"
              disabled={!draft || !!anchorPreview || !!incoming || isPreview}
              onClick={() => {
                if (!draft) return;
                const { oop, ip, preflopSource, preflopTableContext } = draft;
                configuration.onApply({ oop, ip, preflopSource, preflopTableContext });
              }}
            >
              应用双方范围
            </button>
          )}
          <button
            type="button"
            className={configuration ? undefined : s.primary}
            disabled={!draft || !!anchorPreview || !!incoming || isPreview}
            onClick={() => {
              configuration?.onLeave();
              navigate("/solver/real?new=1", { state: { studioDraft: draft } });
            }}
          >
            新建翻后研究　→
          </button>
        </footer>
      </main>
    </div>
  );
}
