import "./hu-tree.css";
import { hasResidentJamAny, residentJamAny } from "../../../contracts/solver/resident-menus";
import { useId, useRef, useState, type Ref } from "react";
import { studyBoard } from "./range-text";
import type { StudyDraft } from "./study-templates";
import {
  applyStreetMenuPreset,
  balancedTwoRaiseMenu,
} from "./study-tree-presets";
export type DraftUpdate = <K extends keyof StudyDraft>(
  key: K,
  value: StudyDraft[K],
) => void;
const splitRaise = (value: string) => {
  const prefix = /^@([0-4]):/.exec(value);
  return prefix
    ? { cap: prefix[1], value: value.slice(prefix[0].length) }
    : { cap: value.startsWith("@") ? "custom" : "auto", value };
};
const formatRaise = (cap: string, value: string) =>
  cap === "auto" ? value : `@${cap}:${value}`;

const modelLabels: Record<string, string> = {
  compressed: "压缩引擎",
  general: "标准引擎",
  postflop: "当前街自定义路径",
  explicit: "河牌自定义路径",
  turn: "转牌固定下注",
  "flop-wide": "完整范围固定下注",
  flop: "翻牌小范围",
  simple: "河牌单尺度",
};

export function StudyTreeEditor({
  draft,
  update,
  firstBudget,
  separateBudget,
  independentFlopRoundLimit,
  allowFourRaises,
  residentMenu = false,
}: {
  draft: StudyDraft;
  update: DraftUpdate;
  separateBudget?: boolean;
  firstBudget?: Ref<HTMLInputElement>;
  independentFlopRoundLimit?: number;
  allowFourRaises?: boolean;
  residentMenu?: boolean;
}) {
  const multi = ["general", "compressed"].includes(draft.model),
    fixed = ["turn", "flop", "flop-wide", "postflop"].includes(draft.model);
  const helpId = useId();
  const helpDialog = useRef<HTMLDialogElement>(null);
  const [notice, setNotice] = useState("");
  const [lastMenus, setLastMenus] = useState<StudyDraft["streetMenus"]>();
  const streets = ["flop", "turn", "river"] as const;
  const streetNames = ["翻牌", "转牌", "河牌"] as const;
  let activeIndex: number | undefined;
  try {
    const count = studyBoard(draft.board).length;
    if (count >= 3 && count <= 5) activeIndex = count - 3;
  } catch {
    /* The situation tab reports invalid cards. */
  }
  const applyPreset = (
    preset: Parameters<typeof applyStreetMenuPreset>[2],
    description: string,
  ) => {
    if (activeIndex === undefined) return;
    const next = applyStreetMenuPreset(draft.streetMenus, activeIndex, preset);
    setLastMenus(draft.streetMenus);
    update("streetMenus", next);
    setNotice(
      streetNames.slice(activeIndex).join("、") + "已套用：" + description,
    );
  };
  const changeMenus = (bet: string, raise: string, description: string) =>
    applyPreset(() => ({ bet, raise }), description);
  const streetMenu = (index: number) => {
    const street = streets[index];
    const menus = draft.streetMenus[street];
    const a = splitRaise(menus[0].raise);
    const b = splitRaise(menus[1].raise);
    const cap = a.cap === b.cap ? a.cap : "custom";
    const toggleSize = (player: number, kind: "bet" | "raise", token: string) => {
      const field = menus[player][kind];
      const { value, cap: seatCap } = kind === "bet" ? { value: field, cap: "auto" } : splitRaise(field);
      const amounts = value
        .split(/[,，]/)
        .map((v) => v.trim())
        .filter(Boolean);
      const matches = (v: string) => v === token ||
        (kind === "bet" && token === residentJamAny && /^(jam|all-in)$/i.test(v));
      const bet = amounts.some(matches)
        ? amounts.filter((v) => !matches(v))
        : [...amounts, token];
      setLastMenus(undefined);
      setNotice("");
      update("streetMenus", {
        ...draft.streetMenus,
        [street]: menus.map((menu, i) =>
          i === player ? { ...menu, [kind]: kind === "bet" ? bet.join(",") : formatRaise(seatCap, bet.join(",")) } : menu,
        ),
      });
    };
    return (
      <fieldset
        key={street}
        data-street-state={
          activeIndex !== undefined && index < activeIndex
            ? "past"
            : index === activeIndex
              ? "start"
              : "next"
        }
      >
        <legend>
          {streetNames[index]}
          {activeIndex !== undefined && index <= activeIndex && (
            <span className="study-tree-origin">
              {index === activeIndex ? "起始街" : "本次不计算"}
            </span>
          )}
        </legend>
        <label className="study-tree-cap">
          加注上限
          <select
            aria-label={`${streetNames[index]} 加注上限`}
            value={cap}
            onChange={(e) => {
              const selected = e.target.value;
              const fill = Number(selected) >= 2 && !a.value.trim() && !b.value.trim();
              setLastMenus(undefined);
              setNotice(fill
                ? `${streetNames[index]}双方加注已填入 2.5x，可修改。首次下注不计入上限。`
                : "");
              update("streetMenus", {
                ...draft.streetMenus,
                [street]: menus.map((m) => ({
                  ...m,
                  raise: formatRaise(selected, fill ? "2.5x" : splitRaise(m.raise).value),
                })),
              });
            }}
          >
            <option value="auto">自动</option>
            <option value="0">0 次</option>
            <option value="1">1 次</option>
            <option value="2">2 次</option>
            <option value="3">3 次</option>
            {(allowFourRaises || cap === "4") && (
              <option value="4">4 次</option>
            )}
            {cap === "custom" && (
              <option value="custom" disabled>
                原始设置
              </option>
            )}
          </select>
        </label>
        {Number(cap) >= 2 && (!a.value.trim() || !b.value.trim()) && (
          <p className="study-tree-notice">CPU 中未填写加注尺度的一方在面对下注时只能跟注或弃牌；第二次加注需要双方都有可达的合法加注。</p>
        )}
        <div className="study-field-grid">
          {([0, 1] as const).flatMap((player) =>
            (["bet", "raise"] as const).map((kind) => (
              <div className="size-editor" key={`${player}:${kind}`}>
                <label>
                  {player === 0 ? "OOP" : "IP"}
                  {kind === "bet" ? "下注 · 底池 %" : "加注"}
                  <input
                    aria-label={`${["翻牌", "转牌", "河牌"][index]} ${player === 0 ? "OOP" : "IP"} ${kind === "bet" ? "下注" : "加注"}`}
                    value={
                      kind === "raise" && cap !== "custom"
                        ? splitRaise(menus[player].raise).value
                        : menus[player][kind]
                    }
                    placeholder={
                      kind === "bet"
                        ? "过牌"
                        : cap === "0"
                          ? "已关闭"
                          : "如 2.5x"
                    }
                    disabled={kind === "raise" && cap === "0"}
                    onChange={(e) => {
                      setLastMenus(undefined);
                      setNotice("");
                      update("streetMenus", {
                        ...draft.streetMenus,
                        [street]: draft.streetMenus[street].map((v, i) =>
                          i === player
                            ? {
                                ...v,
                                [kind]:
                                  kind === "raise" && cap !== "custom"
                                    ? formatRaise(cap, e.target.value)
                                    : e.target.value,
                              }
                            : v,
                        ),
                      });
                    }}
                  />
                </label>
                {residentMenu && (kind === "bet" || cap !== "custom") && (
                  <div className="bet-choices"><button type="button"
                    aria-label={`${streetNames[index]} ${player ? "IP" : "OOP"} GPU 全下${kind === "bet" ? "首注" : "加注"}`}
                    aria-pressed={hasResidentJamAny(menus[player][kind]) ||
                      (kind === "bet" && menus[player].bet.split(/[,，]/).some(v => /^(jam|all-in)$/i.test(v.trim())))}
                    title={kind === "bet" ? "该席位在本街可首注时，始终可选全下；不替换其他下注尺度。" : "该席位在本街面对非全下下注时，可在任意合法加注层全下，即使达到普通加注上限。不是仅第 N 次全下。"}
                    onClick={() => toggleSize(player, kind, residentJamAny)}>
                    {kind === "bet" ? "可全下首注" : "可全下 · 任意加注层"}
                  </button></div>
                )}
                {kind === "bet" && (
                  <div className="bet-choices">
                    {["25%", "33%", "50%", "75%", "100%"].map((token) => (
                      <button
                        key={token}
                        type="button"
                        aria-label={
                          streetNames[index] +
                          " " +
                          (player === 0 ? "OOP" : "IP") +
                          " " +
                          token
                        }
                        aria-pressed={menus[player].bet
                          .split(/[,，]/)
                          .some((v) => v.trim() === token)}
                        onClick={() => toggleSize(player, kind, token)}
                      >
                        {token}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )),
          )}
        </div>
      </fieldset>
    );
  };
  return (
    <section className="study-tree-editor" aria-label="行动树与计算">
      <div className="study-tree-actions">
        <div className="study-tree-model-row">
          <strong aria-label="求解起始街" className="study-tree-start">
            {activeIndex === undefined
              ? "待确认公共牌"
              : multi
                ? "从" + streetNames[activeIndex] + "计算"
                : "公共牌 · " + streetNames[activeIndex]}
          </strong>
          <details className="study-tree-advanced">
            <summary>高级 · {modelLabels[draft.model]}</summary>
            <label>
              计算模型
              <select
                aria-label="计算模型"
                value={draft.model}
                onChange={(e) => update("model", e.target.value)}
              >
                <optgroup label="每街多尺度">
                  <option value="compressed">每街多尺度 · 压缩（默认）</option>
                  <option value="general">每街多尺度 · 标准</option>
                </optgroup>
                <optgroup label="其他模型">
                  <option value="postflop">当前街 · 自定义下注路径</option>
                  <option value="explicit">河牌 · 自定义下注路径</option>
                  <option value="turn">转牌→河牌 · 每街固定下注</option>
                  <option value="flop-wide">翻牌三街 · 完整范围固定下注</option>
                  <option value="flop">翻牌三街 · 每方16组合</option>
                  <option value="simple">河牌 · 单一下注尺度</option>
                </optgroup>
              </select>
            </label>
          </details>
          <button type="button" onClick={() => helpDialog.current?.showModal()}>
            配置说明
          </button>
        </div>
        {multi && activeIndex === undefined ? (
          <p className="study-tree-invalid" role="status">
            请在「局面」填写 3–5 张有效公共牌。
          </p>
        ) : multi && activeIndex !== undefined ? (
          <>
            <div
              className="study-tree-quick"
              role="group"
              aria-label="下注尺度快捷设置"
            >
              <span className="study-tree-preset-label">快捷设置</span>
              <button
                type="button"
                onClick={() => changeMenus("50%", "@0:", "半池，不加注")}
              >
                半池，不加注
              </button>
              <button
                type="button"
                onClick={() =>
                  changeMenus("33%,75%", "@0:", "33% / 75%，不加注")
                }
              >
                33% / 75%，不加注
              </button>
              <button
                type="button"
                onClick={() =>
                  changeMenus("33%,75%", "@1:2.5x", "33% / 75%，2.5× 加注一次")
                }
              >
                33% / 75%，2.5× 加注
              </button>
              <button
                type="button"
                title="双方翻牌 33/75%，转牌 50/100%，河牌 33/100%，每街至多两次普通加注（跟注后底池 60%）。研究模板，非当前牌面最优尺度；实际可用行动与资源以预检为准。"
                onClick={() =>
                  applyPreset(balancedTwoRaiseMenu, "均衡进阶（最多 2 次普通加注）")
                }
              >
                均衡进阶・2 次加注
              </button>
              {lastMenus && (
                <button
                  type="button"
                  onClick={() => {
                    update("streetMenus", lastMenus);
                    setLastMenus(undefined);
                    setNotice("已撤销快捷设置。");
                  }}
                >
                  撤销快捷设置
                </button>
              )}
            </div>
            {notice && (
              <p role="status" className="study-tree-notice">
                {notice}
              </p>
            )}
            <div
              className="study-tree-streets"
              data-active-streets={3 - activeIndex}
            >
              {streets
                .slice(activeIndex)
                .map((_, index) => streetMenu(activeIndex + index))}
            </div>
            {activeIndex > 0 && (
              <details key={activeIndex} className="study-tree-earlier">
                <summary>先前街设置 · 本次不计算</summary>
                <div
                  className="study-tree-streets"
                  data-active-streets={activeIndex}
                >
                  {streets
                    .slice(0, activeIndex)
                    .map((_, index) => streetMenu(index))}
                </div>
              </details>
            )}
          </>
        ) : (
          <>
            {draft.model === "explicit" || draft.model === "postflop" ? (
              <label>
                当前街下注与加注路径
                <textarea
                  aria-label="下注与加注路径"
                  rows={4}
                  value={draft.treeText}
                  onChange={(e) => update("treeText", e.target.value)}
                />
              </label>
            ) : draft.model === "simple" ? (
              <label>
                OOP下注 / 底池 %
                <input
                  aria-label="下注百分比"
                  value={draft.betPercent}
                  onChange={(e) => update("betPercent", e.target.value)}
                />
              </label>
            ) : null}
            {fixed && (
              <fieldset>
                <legend>后续街固定下注尺寸</legend>
                <div className="study-field-grid">
                  {(
                    [
                      ...(draft.model.startsWith("flop")
                        ? ([
                            ["flopOop", "翻牌 OOP"],
                            ["flopIp", "翻牌 IP"],
                          ] as const)
                        : []),
                      ...(draft.model !== "postflop" ||
                      draft.board.trim().split(/\s+/).length === 3
                        ? ([
                            ["turnOop", "转牌 OOP"],
                            ["turnIp", "转牌 IP"],
                          ] as const)
                        : []),
                      ["riverOop", "河牌 OOP"],
                      ["riverIp", "河牌 IP"],
                    ] as const
                  ).map(([key, title]) => (
                    <label key={key}>
                      {title}下注 bb
                      <input
                        aria-label={`${title} 下注 bb`}
                        value={draft[key]}
                        onChange={(e) => update(key, e.target.value)}
                      />
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
          </>
        )}
      </div>
      {!separateBudget && (
        <StudyBudget
          draft={draft}
          update={update}
          firstBudget={firstBudget}
          limit={activeIndex === 0 ? independentFlopRoundLimit : undefined}
        />
      )}
      <dialog
        ref={helpDialog}
        className="study-config-help"
        aria-labelledby={helpId}
      >
        <header>
          <h2 id={helpId}>配置说明</h2>
          <button type="button" onClick={() => helpDialog.current?.close()}>
            关闭
          </button>
        </header>
        <section>
          <h3>怎么选模型？</h3>
          <p>
            按公共牌选择起始街：三张从翻牌、四张从转牌、五张只算河牌。默认压缩引擎支持每街多尺度，可在「高级」切换标准引擎或沿用旧模型。先预检，再决定是否收窄范围或尺寸。
          </p>
        </section>
        <section>
          <h3>下注和加注怎么填？</h3>
          <ul>
            <li>
              同一街双方共享加注上限，首次下注不计数。选 2 次可走「下注 → 加注 → 再加注」。换街后重新计数。新建桌面 CPU/GPU 研究最低下注 1 bb，加注增量不得小于上次完整加注；引擎过滤不合法的尺度，不抬高原始金额。全下例外依各引擎的行动树规则。
            </li>
            <li>
              用逗号分隔多个尺度，如 17.5%,42%,125%。多街 CPU 菜单每方每街至多 8 档首注和 8 档加注；首注填底池百分数（0.01%–1000%），不支持固定 bb。加注的 60% 指跟注后底池的 60% 增量，2.5x 指加注到对方本街投入的 2.5 倍，CPU 的 jam 是受普通加注上限约束的全下加注。留空表示该方没有对应主动行动。双方都未填加注时，选择 2–4 次会填入 2.5x，可修改。实际金额以合法行动树和预检为准。
            </li>
            <li>
              桌面 CPU 和 GPU 选「自动」时，填写尺度后最多普通加注一次。0 次关闭普通加注。GPU 在跟平后 SPR ≤ 1.5 时仍可全下。选用 GPU 后，可为某一街、某一方单独启用全下首注或全下加注（jam-any）。全下加注在任意合法层可选，不受普通加注上限限制；不支持只在第 N 次加注时全下。原始设置保留两方不一致的旧文本，改选上限时才会统一。快捷设置只修改当前街及后续街。
            </li>
            <li>
              当前街路径：每行一条，例如「下注至 5 &gt; 加注至 12」或「过牌 &gt;
              下注 50%」。后续固定下注用 bb，0 表示该方不主动下注。
            </li>
          </ul>
        </section>
        <section>
          <h3>预算和目标误差</h3>
          <p>
            快捷选项只填参数，不会启动解算。达到误差目标、时间上限或迭代上限之一就会停止。目标误差是
            NashConv 占底池的比例，越低越难；预算用尽还未达标会标注。
          </p>
        </section>
      </dialog>
    </section>
  );
}

export function StudyBudget({
  draft,
  update,
  firstBudget,
  limit,
}: {
  draft: StudyDraft;
  update: DraftUpdate;
  firstBudget?: Ref<HTMLInputElement>;
  limit?: number;
}) {
  const changeBudget = (
    seconds: string,
    iterations: string,
    target: string,
  ) => {
    update("maxSeconds", seconds);
    update(
      "maxIterations",
      String(Math.min(Number(iterations), limit ?? 100000)),
    );
    update("targetQuality", target);
  };
  return (
    <fieldset className="study-tree-budget">
      <legend>计算预算与质量</legend>
      <div
        role="group"
        aria-label="计算预算快捷设置"
        className="study-tree-quick"
      >
        <button type="button" onClick={() => changeBudget("15", "2000", "0.5")}>
          快速试算
        </button>
        <button
          type="button"
          onClick={() => changeBudget("60", "10000", "0.1")}
        >
          常规研究
        </button>
        <button
          type="button"
          onClick={() => changeBudget("300", "50000", "0.05")}
        >
          更长预算
        </button>
      </div>
      <div className="study-field-grid">
        <label>
          时间上限 · 秒
          <input
            aria-label="时间上限 秒"
            ref={firstBudget}
            type="number"
            min={1}
            max={600}
            value={draft.maxSeconds}
            onChange={(e) => update("maxSeconds", e.target.value)}
          />
        </label>
        <label>
          迭代上限
          <input
            aria-label="迭代上限"
            type="number"
            min={1}
            max={limit ? limit : 100000}
            value={
              limit && Number(draft.maxIterations) > limit
                ? String(limit)
                : draft.maxIterations
            }
            onChange={(e) => update("maxIterations", e.target.value)}
          />
        </label>
        <label>
          {limit === 1000 ? "半 NashConv · 底池 %" : "目标误差 · 底池 %"}
          <input
            aria-label="目标质量 %"
            type="number"
            min={0.001}
            max={10}
            step="any"
            value={draft.targetQuality}
            onChange={(e) => update("targetQuality", e.target.value)}
          />
        </label>
      </div>
    </fieldset>
  );
}
