import { ScrubSlider } from "../../shared/ScrubSlider";
import { useMemo, useState, useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useProductAppearance } from "../../app/product-appearance";
import { ProductNav } from "../play/ProductNav";
import type { RangeWeights } from "../study/domain";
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
  slots,
  storageKey,
  transfer,
  type StudioData,
} from "./studio-session";
import s from "./RangeStudio.module.css";

const noBoard: string[] = [];
function restore() {
  try {
    const saved = localStorage.getItem(storageKey);
    return { data: saved ? parseStudio(saved) : blankStudio(), broken: false };
  } catch {
    return { data: blankStudio(), broken: true };
  }
}
const percent = (v: number) => amount(v, 2) + "%";
const other: Partial<Record<Slot, Slot>> = {
  three: "call",
  call: "three",
  defend: "four",
  four: "defend",
};
const path: Record<Slot, Slot[]> = {
  open: ["open"],
  call: ["open", "call"],
  three: ["open", "three"],
  defend: ["open", "three", "defend"],
  four: ["open", "three", "four"],
  last: ["open", "three", "four", "last"],
};
function summary(data: StudioData) {
  try {
    return { draft: transfer(data, slots[data.slot][2]), error: "" };
  } catch (e) {
    return {
      draft: undefined,
      error: e instanceof Error ? e.message : "请检查范围与金额",
    };
  }
}
export function RangeStudio() {
  const { coral, night } = useProductAppearance();
  const picker = useRef<HTMLInputElement>(null);
  const [isPreview, setPreview] = useState(false);
  const [incoming, setIncoming] = useState<StudioData>();
  const navigate = useNavigate(),
    route = useLocation();
  const [start] = useState(restore);
  const [data, setData] = useState(start.data);
  const [saveIssue, setSaveIssue] = useState("");
  const [redistribute, setRedistribute] = useState(false),
    [mixed, setMixed] = useState(false);
  const [past, setPast] = useState<Ranges[]>([]),
    [future, setFuture] = useState<Ranges[]>([]);
  const [note, setNote] = useState(""),
    [anchorTarget, setAnchorTarget] = useState<number>();
  const { ranges: r, sizes, slot } = data;
  const [seat, action, end] = slots[slot];
  const weights = r[slot],
    sibling = other[slot];
  const anchors = data.anchors[slot] ?? [];
  const limit = useMemo(
    () => capacity(r, slot, redistribute),
    [r, slot, redistribute],
  );
  const { draft, error } = useMemo(() => summary(data), [data]);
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
    if (start.broken) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(data));
      setSaveIssue("");
    } catch {
      setSaveIssue("浏览器存储不可用，当前更改未保存");
    }
  }, [data, start.broken]);
  function select(key: Slot) {
    setData({ ...data, slot: key });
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
            changed.map((k) => slots[k].slice(0, 2).join(" ")).join("、")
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
      [JSON.stringify({ format: "riverline-hu-line/1", data })],
      { type: "application/json" },
    );
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "Riverline-HU-" + sizes.stack + "bb.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  async function readLine(file: File) {
    try {
      if (file.size > 4 * 1024 * 1024) throw Error();
      const parsed = JSON.parse(await file.text());
      if (parsed.format !== "riverline-hu-line/1") throw Error();
      setIncoming(parseStudio(JSON.stringify(parsed.data)));
      setNote("");
    } catch {
      setNote("行动线文件无效或大于 4 MiB，原范围已保留");
    }
  }
  const actionText = (k: Slot) =>
    slots[k][1] +
    (k === "three" || k === "open" || k === "four"
      ? " " + (sizes[k] || "—")
      : "");
  return (
    <div
      className={s.root}
      data-hu-visual={coral && !night ? "day" : "matte"}
      data-four-color
    >
      <ProductNav />
      <main className={s.studio}>
        <header className={s.top}>
          <h1>翻前范围</h1>
          <span>HU · 0.5 / 1 bb</span>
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
            {!start.broken && !saveIssue && (
              <svg viewBox="0 0 20 20" aria-hidden="true">
                <circle cx="10" cy="10" r="8" />
                <path d="m6.5 10 2.4 2.4 4.7-5" />
              </svg>
            )}
            {start.broken
              ? "本机草稿无法读取，未覆盖"
              : saveIssue || "本浏览器自动保存"}
          </span>
          {route.state?.fromEditor && (
            <button onClick={() => navigate(-1)}>返回原研究</button>
          )}
        </header>
        <div className={s.layout}>
          <aside className={s.rail}>
            <div className={s.head}>
              <b>翻前行动线</b>
              <small>全牌覆盖</small>
            </div>
            {lineKeys.map((k) => (
              <button
                key={k}
                className={s.node}
                data-call={k === "call" || k === "defend" || k === "last"}
                data-path={onLine.includes(k)}
                aria-pressed={slot === k}
                onClick={() => select(k)}
              >
                <span>{slots[k][0]}</span>
                <strong>{actionText(k)}</strong>
                <b>{percent(coverage(r[k]))}</b>
                <i aria-hidden="true">
                  <i style={{ width: coverage(r[k]) + "%" }} />
                </i>
              </button>
            ))}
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
              <button onClick={() => picker.current?.click()}>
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
            {incoming && (
              <div className={s.confirm} role="alert">
                用导入的 {incoming.sizes.stack} bb
                行动线替换当前全部范围和锚点？
                <div>
                  <button
                    onClick={() => {
                      setPast([]);
                      setFuture([]);
                      setData(incoming);
                      setIncoming(undefined);
                      setAnchorTarget(undefined);
                      setRedistribute(false);
                      setNote("已导入行动线与锚点");
                    }}
                  >
                    确认替换
                  </button>{" "}
                  <button onClick={() => setIncoming(undefined)}>取消</button>
                </div>
              </div>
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
                {parent > 0 ? (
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
                      弃牌{" "}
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
                  key={slot}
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
                        ? { call, raise, base }
                        : undefined,
                    undo: past.length ? () => travel(false) : undefined,
                    redo: future.length ? () => travel(true) : undefined,
                    constrain,
                    generate: ({ shape, upper, lower }) =>
                      generateRange(
                        shape,
                        Number(upper),
                        shape === "band" ? upstream : weights,
                        Number(lower),
                      ),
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
                  : note || "模拟范围 · 非 GTO　　动作占比按本席到达量计算"}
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
            {path[end]
              .map((k) => slots[k][0] + " " + actionText(k))
              .join(" → ")}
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
          <button
            className={s.primary}
            disabled={!draft || !!anchorPreview || !!incoming || isPreview}
            onClick={() =>
              navigate("/solver/real?new=1", { state: { studioDraft: draft } })
            }
          >
            新建翻后研究　→
          </button>
        </footer>
      </main>
    </div>
  );
}
