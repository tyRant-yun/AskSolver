import { useState } from "react";
import { actionLabel } from "./action-label";
import { StudyInspector } from "./StudyInspector";
import { StudyLayout } from "./StudyLayout";
import { ComboFrequencies } from "./ComboFrequencies";
import { usePreflopStudy } from "./use-preflop-study";
import { ResultMatrix } from "./ResultViews";
import { StudyActions } from "./StudyActions";
import { comboHand, handComboDetails, rangeClasses } from "./workbench-data";
import { CardSlots } from "../../shared/CardSlots";
import { ComboCards } from "../../shared/ui";
import { callAnalysis, connectAnalysis } from "./client";
import type { PreflopStudyHandoff } from "./preflop-study";
import s from "./PreflopStudy.module.css";

export function PreflopStudy({
  onHandoff,
}: {
  onHandoff: (value: PreflopStudyHandoff) => void;
}) {
  const [matrixFocus, setMatrixFocus] = useState(false);
  const [path, setPath] = useState<number[]>([]);
  const [player, setPlayer] = useState<0 | 1>();
  const [tab, setTab] = useState("strategy");
  const [hand, setHand] = useState("AA");
  const [selectedAction, setSelectedAction] = useState<string>();
  const [board, setBoard] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const { value: node, loading, error } = usePreflopStudy(path, player);
  const other = usePreflopStudy(path, node?.player === 0 ? 1 : 0);
  const rows =
    node?.items.filter(
      (row) =>
        !selectedAction ||
        (row.allocation?.[node.actions.indexOf(selectedAction)] ?? 0) > 0,
    ) ?? [];
  const details = handComboDetails(hand, node?.items ?? [], []);
  function navigate(next: number[]) {
    setPlayer(undefined);
    setSelectedAction(undefined);
    setPath(next);
    setBoard([]);
  }
  async function handoff() {
    try {
      const value = (
        await callAnalysis<PreflopStudyHandoff>(
          await connectAnalysis(),
          "real_preflop_handoff",
          { path, board },
        )
      ).data;
      onHandoff(value);
    } catch (e) {
      setMessage(String(e));
    }
  }
  return (
    <section className={s.root} aria-label="翻前研究工作台">
      <nav className={s.path} aria-label="翻前行动路径">
        <button onClick={() => navigate([])}>翻前起点</button>
        {node?.labels.map((label, i) => (
          <button key={i} onClick={() => navigate(path.slice(0, i + 1))}>
            {label}
          </button>
        ))}
      </nav>
      <div className={s.spot}>
        <strong>HU 100BB · 多尺寸翻前参考</strong>
        <span>底池 {node?.potBb ?? 1.5} bb</span>
        <span>有效后手 {node?.stackBb ?? 99} bb</span>
        <span>
          {node?.actor === 1
            ? "SB / IP"
            : node?.actor === 0
              ? "BB / OOP"
              : "翻前结束"}
        </span>
        <small>候选参考 · 零抽水假设</small>
      </div>
      <div className="study-view-tools">
        <button
          aria-pressed={matrixFocus}
          onClick={() => setMatrixFocus(!matrixFocus)}
        >
          {matrixFocus ? "恢复组合与筛选" : "矩阵聚焦"}
        </button>
        {selectedAction && (
          <button onClick={() => setSelectedAction(undefined)}>
            清除行动筛选 ×
          </button>
        )}
      </div>
      <StudyLayout wide={tab === "ranges"} focus={matrixFocus}>
        <section className={s.workspace}>
          <div role="tablist" className={s.tabs} aria-label="翻前研究视图">
            {[
              ["strategy", "策略"],
              ["ranges", "双方范围"],
            ].map(([value, title]) => (
              <button
                role="tab"
                aria-selected={tab === value}
                onClick={() => setTab(value)}
                key={value}
              >
                {title}
              </button>
            ))}
          </div>
          {loading && <p role="status">读取翻前范围与混合策略…</p>}
          {error && <p role="alert">{error}</p>}
          <div
            hidden={tab !== "strategy"}
            role="tabpanel"
            aria-label="翻前策略"
          >
            <div className={s.tools}>
              <strong>
                {node?.player === 0 ? "BB / OOP" : "SB / IP"} 全范围策略
              </strong>
              <button
                onClick={() => setPlayer(0)}
                aria-pressed={node?.player === 0}
              >
                BB
              </button>
              <button
                onClick={() => setPlayer(1)}
                aria-pressed={node?.player === 1}
              >
                SB
              </button>
              <button onClick={() => setSelectedAction(undefined)}>
                全部行动
              </button>
            </div>
            <ResultMatrix
              rows={rows}
              classes={node?.classes ?? []}
              actions={node?.actions ?? []}
              metric="strategy"
              selected={hand}
              onSelect={setHand}
              label="翻前全范围矩阵"
            />
            <small>
              色段为组合行动频率；范围按双方兼容私牌及公开行动条件化。
              {selectedAction ? "当前显示所选行动正频率组合。" : ""}
            </small>
          </div>
          <div
            hidden={tab !== "ranges"}
            role="tabpanel"
            aria-label="翻前双方范围"
          >
            <div className={`${s.ranges} study-preflop-ranges`}>
              {[node, other.value].map((v, i) => (
                <div key={i}>
                  <h3>{v?.player === 0 ? "BB / OOP" : "SB / IP"} 条件范围</h3>
                  <ResultMatrix
                    rows={v?.items ?? []}
                    classes={rangeClasses(v?.items ?? [])}
                    actions={[]}
                    metric="weight"
                    selected={hand}
                    onSelect={setHand}
                    label={`${v?.player === 0 ? "BB" : "SB"}翻前范围矩阵`}
                  />
                </div>
              ))}
            </div>
            <p>
              来源未提供可靠权益/EV，当前仅显示真实候选范围与频率。进入翻后求解后显示真实权益/EV分布。
            </p>
          </div>
        </section>
        <aside className={s.sidebar} hidden={tab === "ranges"}>
          <StudyActions
            actions={node?.actions ?? []}
            frequencies={node?.frequencies ?? []}
            context={
              node
                ? {
                    potBb: node.potBb,
                    investedBb: node.investedBb,
                    actor: node.actor,
                  }
                : undefined
            }
            onContinue={
              node?.status === "decision"
                ? (i) => navigate([...path, i])
                : undefined
            }
            onRange={setSelectedAction}
          />
          {node?.status === "flop" && (
            <section className={s.handoff}>
              <h3>翻前下注已闭合</h3>
              <p>
                选择翻牌，带入双方条件范围、底池 {node.potBb}bb、有效后手{" "}
                {node.stackBb}bb。
              </p>
              <CardSlots
                label="选择翻牌"
                cards={board}
                count={3}
                onChange={setBoard}
              />
              <button
                disabled={board.length !== 3}
                onClick={() => void handoff()}
              >
                带入翻后研究
              </button>
            </section>
          )}
          {(node?.status === "fold" || node?.status === "all-in") && (
            <p>
              {node.status === "fold" ? "弃牌结束" : "全下结束"}
              ，此分支不进入普通翻牌配置。
            </p>
          )}
          <StudyInspector
            selection={hand}
            filters={
              <>
                <p>翻前可按行动正频率筛选，成牌/听牌分类在翻后提供。</p>
                {node?.actions.map((action) => (
                  <button
                    key={action}
                    aria-pressed={selectedAction === action}
                    onClick={() => setSelectedAction(action)}
                  >
                    {actionLabel(
                      action,
                      node
                        ? {
                            potBb: node.potBb,
                            investedBb: node.investedBb,
                            actor: node.actor,
                          }
                        : undefined,
                    )}
                  </button>
                ))}
                <button onClick={() => setSelectedAction(undefined)}>
                  清除行动筛选
                </button>
              </>
            }
          >
            <h3>{hand} · 具体花色组合</h3>
            <div className={s.combos}>
              {details.map((v) => (
                <button
                  key={v.combo}
                  onClick={() => setHand(comboHand(v.combo))}
                  title={v.reason ?? "来源候选频率"}
                >
                  <ComboCards combo={v.combo} />
                  {v.row?.allocation ? (
                    <ComboFrequencies
                      actions={node?.actions ?? []}
                      allocation={v.row.allocation}
                      context={
                        node
                          ? {
                              potBb: node.potBb,
                              investedBb: node.investedBb,
                              actor: node.actor,
                            }
                          : undefined
                      }
                    />
                  ) : (
                    <small>{v.reason ?? "未提供策略"}</small>
                  )}
                </button>
              ))}
            </div>
          </StudyInspector>
          <p className={s.muted}>
            翻前未提供可靠EV/EQ；候选频率不等于完整GTO，也不是0.5 Bot整体策略。
          </p>
          {message && <p role="alert">{message}</p>}
          <details>
            <summary>来源与覆盖详情</summary>
            <p>
              23个决策节点 ·
              2/2.5/3BB开池与limp。HU100BB、0.5/1BB盲，无ante，零抽水假设。
            </p>
            <p>
              {node?.source.name} · {node?.source.blueprintHash}
            </p>
          </details>
        </aside>
      </StudyLayout>
    </section>
  );
}
