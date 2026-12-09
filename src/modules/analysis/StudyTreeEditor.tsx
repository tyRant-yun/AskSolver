import type { Ref } from "react";
import type { StudyDraft } from "./study-templates";
export type DraftUpdate = <K extends keyof StudyDraft>(
  key: K,
  value: StudyDraft[K],
) => void;
export function StudyTreeEditor({
  draft,
  update,
  firstBudget,
}: {
  draft: StudyDraft;
  update: DraftUpdate;
  firstBudget?: Ref<HTMLInputElement>;
}) {
  const multi = ["general", "compressed"].includes(draft.model),
    fixed = ["turn", "flop", "flop-wide", "postflop"].includes(draft.model);
  return (
    <section className="study-tree-editor" aria-label="行动树与计算">
      <h2>行动树与计算</h2>
      <p>
        范围是当前求解起点的权重；下注按模型指定的街道继续，不自动套用翻后行动筛选。
      </p>
      <label>
        计算模型
        <select
          aria-label="计算模型"
          value={draft.model}
          onChange={(e) => update("model", e.target.value)}
        >
          <optgroup label="常用模型">
            <option value="turn">转牌→河牌 · 每街固定下注</option>
            <option value="explicit">河牌 · 多尺度与加注</option>
            <option value="postflop">
              当前街多尺度 · 未来固定下注/过牌摊牌
            </option>
          </optgroup>
          <optgroup label="高级模型（容量须预检）">
            <option value="flop">翻牌三街 · 每方16组合</option>
            <option value="flop-wide">翻牌三街 · 完整范围固定下注</option>
            <option value="general">每街多尺度 · 分页模型</option>
            <option value="compressed">每街多尺度 · 压缩模型4GiB</option>
            <option value="simple">河牌 · 单一底池比例下注</option>
          </optgroup>
        </select>
      </label>
      {multi ? (
        <>
          <p>
            各街尺寸按当时底池；逗号分隔多个尺寸，允许33%,75%、2.5x加注、a全下。空值表示没有主动下注/加注。
          </p>
          {(["flop", "turn", "river"] as const).map((street, index) => (
            <fieldset key={street}>
              <legend>{["翻牌", "转牌", "河牌"][index]}</legend>
              <div className="study-field-grid">
                {([0, 1] as const).flatMap((player) =>
                  (["bet", "raise"] as const).map((kind) => (
                    <label key={`${player}:${kind}`}>
                      {player === 0 ? "OOP" : "IP"}
                      {kind === "bet" ? "下注" : "加注"}
                      <input
                        aria-label={`${["翻牌", "转牌", "河牌"][index]} ${player === 0 ? "OOP" : "IP"} ${kind === "bet" ? "下注" : "加注"}`}
                        value={draft.streetMenus[street][player][kind]}
                        onChange={(e) =>
                          update("streetMenus", {
                            ...draft.streetMenus,
                            [street]: draft.streetMenus[street].map((v, i) =>
                              i === player
                                ? { ...v, [kind]: e.target.value }
                                : v,
                            ),
                          })
                        }
                      />
                    </label>
                  )),
                )}
              </div>
            </fieldset>
          ))}
        </>
      ) : (
        <>
          {draft.model === "explicit" || draft.model === "postflop" ? (
            <label>
              当前街下注与加注路径
              <textarea
                aria-label="下注与加注路径"
                rows={6}
                value={draft.treeText}
                onChange={(e) => update("treeText", e.target.value)}
              />
              <small>
                例如：下注 50%；下注至 5 &gt; 加注至 12；过牌 &gt; 下注
                100%。过牌/跟注/弃牌由引擎保留，不自动剪枝。
              </small>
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
              <p>
                0表示该街该方仅过牌摊牌。当前街多尺度模型使用上面的树，后续金额按原模型固定，不承诺任意全街树。
              </p>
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
      <fieldset>
        <legend>计算预算与质量</legend>
        <div className="study-field-grid">
          <label>
            时间上限 秒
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
              max={100000}
              value={draft.maxIterations}
              onChange={(e) => update("maxIterations", e.target.value)}
            />
          </label>
          <label>
            目标NashConv / 底池 %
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
        <p>
          内存上限由模型固定，预检按完整有效范围与树计算；预算结束但未达标的结果会明确标注，不用于评分或Bot。
        </p>
      </fieldset>
    </section>
  );
}
