import { useCallback, useEffect, useRef, useState } from "react";
import { actionLineReach } from "./action-line-reach";
import { preflopSourceNames, samePreflopSource } from "./preflop-study";
import { HuReferenceButton } from "./HuReference";
import { HuResearchWorkbench } from "./HuResearchWorkbench";
import { usePreflopStudy } from "./use-preflop-study";
import { callAnalysis, connectAnalysis } from "./client";
import { CardSlots } from "../../shared/CardSlots";
import { isSetupEnglish } from "../../i18n/study-setup";
import type {
  PreflopStudyHandoff,
  PreflopStudyNode,
  PreflopStudySource,
} from "./preflop-study";

function matches(
  value: PreflopStudyNode | undefined,
  dataset: PreflopStudySource,
  path: number[],
  player?: 0 | 1,
) {
  return (
    !!value &&
    (dataset === "existing"
      ? value.source.id === "new-no-rake"
      : value.source.id === dataset) &&
    value.path.length === path.length &&
    value.path.every((v, i) => v === path[i]) &&
    (player === undefined || player === value.player)
  );
}

export function PreflopStudy({
  onHandoff,
  dataset,
  onDataset,
}: {
  onHandoff: (value: PreflopStudyHandoff) => void;
  dataset: PreflopStudySource;
  onDataset: (next: PreflopStudySource) => void;
}) {
  // Dataset is the identity boundary for user selections and in-flight requests.
  return (
    <PreflopSourceWorkbench
      key={dataset}
      {...{ onHandoff, dataset, onDataset }}
    />
  );
}
function PreflopSourceWorkbench({
  onHandoff,
  dataset,
  onDataset,
}: {
  onHandoff: (value: PreflopStudyHandoff) => void;
  dataset: PreflopStudySource;
  onDataset: (next: PreflopStudySource) => void;
}) {
  const candidate = dataset !== "existing";
  const [path, setPath] = useState<number[]>([]);
  const [player, setPlayer] = useState<0 | 1>();
  const [hero, setHero] = useState("");
  const [metric, setMetric] = useState<"strategy" | "weight" | "equity" | "ev">(
    "strategy",
  );
  const [board, setBoard] = useState<string[]>([]);
  const [pot, setPot] = useState("");
  const [stack, setStack] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, reload] = useState(0);
  const [wantBoth, setWantBoth] = useState(false);
  const epoch = useRef(0);
  useEffect(
    () => () => {
      epoch.current++;
    },
    [],
  );
  const main = usePreflopStudy(path, player, dataset, revision);
  const node = matches(main.value, dataset, path, player)
    ? main.value
    : undefined;
  const otherSeat = node?.player === 0 ? 1 : 0;
  const secondary = usePreflopStudy(
    path,
    otherSeat,
    dataset,
    revision,
    wantBoth && !!node,
  );
  const other = matches(secondary.value, dataset, path, otherSeat)
    ? secondary.value
    : undefined;
  const pair =
    node && other && samePreflopSource(node.source, other.source)
      ? node.player === 0
        ? [node, other]
        : [other, node]
      : undefined;
  const series = pair
    ? ([
        { label: "BB / OOP", rows: pair[0].items },
        { label: "SB / IP", rows: pair[1].items },
      ] as [
        { label: string; rows: PreflopStudyNode["items"] },
        { label: string; rows: PreflopStudyNode["items"] },
      ])
    : undefined;
  const loadActionLine = useCallback(async () => {
    if (!node) return undefined;
    if (!path.length) return actionLineReach(node, node, []);
    const connection = await connectAnalysis();
    const read = async (prefix: number[], seat?: 0 | 1) => {
      const { data } = await callAnalysis<PreflopStudyNode>(
        connection,
        "real_preflop_query",
        {
          path: prefix,
          player: seat,
          dataset,
          limit: 1,
        },
      );
      if (
        !matches(data, dataset, prefix, seat) ||
        !samePreflopSource(data.source, node.source)
      )
        throw Error("行动线与当前翻前数据不一致");
      return data;
    };
    const [root, ...parents] = await Promise.all([
      read([], node.player),
      ...path.map((_, i) => read(path.slice(0, i))),
    ]);
    return actionLineReach(
      root,
      node,
      parents.map((parent, i) =>
        parent.actor === parent.player
          ? (parent.frequencies[path[i]]?.frequency ?? null)
          : null,
      ),
    );
  }, [node, path, dataset]);
  const useBb = (value: string) =>
    /^\d+(?:\.\d{1,2})?$/.test(value.trim()) &&
    Number(value) >= 0.01 &&
    Number(value) <= 100000;
  const valid =
    board.length === 3 &&
    board.every(Boolean) &&
    (!candidate || (useBb(pot) && useBb(stack)));
  function invalidateHandoff() {
    epoch.current++;
    setBusy(false);
    setError("");
  }
  function navigate(next: number[]) {
    invalidateHandoff();
    setPath(next);
    setPlayer(undefined);
    setHero("");
    setBoard([]);
    setPot("");
    setStack("");
  }
  async function handoff() {
    if (!node || node.status !== "flop" || !valid || busy) return;
    const ticket = ++epoch.current;
    setBusy(true);
    setError("");
    try {
      const { data } = await callAnalysis<PreflopStudyHandoff>(
        await connectAnalysis(),
        "real_preflop_handoff",
        {
          path,
          board,
          dataset,
          scenario: candidate
            ? { potBb: Number(pot), stackBb: Number(stack) }
            : undefined,
        },
      );
      if (
        !samePreflopSource(node.source, data.source) ||
        JSON.stringify(data.path) !== JSON.stringify(path) ||
        JSON.stringify(data.board) !== JSON.stringify(board) ||
        data.pot !==
          Math.round((candidate ? Number(pot) : node.potBb!) * 100) ||
        data.stack !==
          Math.round((candidate ? Number(stack) : node.stackBb!) * 100)
      )
        throw Error("HU 参考在交接前已更新，请重新加载并确认行动线");
      if (ticket === epoch.current) onHandoff(data);
    } catch (e) {
      if (ticket === epoch.current) setError(String(e));
    } finally {
      if (ticket === epoch.current) setBusy(false);
    }
  }
  const handoffForm = (
    <section className="hu-preflop-handoff" aria-label="翻牌交接">
      <h3>翻前下注已闭合</h3>
      {candidate ? (
        <>
          <p>来源未核验筹码与抽水配置。请填写本次研究的翻牌底池与有效后手。</p>
          <div className="hu-preflop-ledger">
            <label>
              翻牌底池（bb）
              <input
                aria-label="翻牌底池（bb）"
                inputMode="decimal"
                value={pot}
                onChange={(e) => {
                  invalidateHandoff();
                  setPot(e.target.value);
                }}
              />
            </label>
            <label>
              翻牌有效后手（bb）
              <input
                aria-label="翻牌有效后手（bb）"
                inputMode="decimal"
                value={stack}
                onChange={(e) => {
                  invalidateHandoff();
                  setStack(e.target.value);
                }}
              />
            </label>
          </div>
        </>
      ) : (
        <p>
          交接双方范围、底池 {node?.potBb} bb、有效后手 {node?.stackBb} bb。
        </p>
      )}
      <CardSlots
        label="选择翻牌"
        cards={board}
        count={3}
        onChange={(cards) => {
          invalidateHandoff();
          setBoard(cards);
        }}
      />
      <button disabled={busy || !valid} onClick={() => void handoff()}>
        带入翻后研究
      </button>
      {error && <p role="alert">{error}</p>}
    </section>
  );
  return (
    <section aria-label="翻前研究工作台">
      <HuResearchWorkbench
        preflop={{
          identity: node?.source.blueprintHash ?? dataset,
          rootLabel: "翻前起点",
          sourceControl: (
            <label className="hu-preflop-source">
              翻前来源
              <select
                aria-label="翻前来源"
                value={dataset}
                disabled={busy}
                onChange={(e) =>
                  onDataset(e.target.value as PreflopStudySource)
                }
              >
                {Object.entries(preflopSourceNames)
                  .filter(([id]) => id !== "existing" || dataset === id)
                  .map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
              </select>
            </label>
          ),
          unavailable: main.error ? (
            <section className="hu-empty" data-hu-unavailable>
              <strong>
                {isSetupEnglish()
                  ? "The selected HU candidate could not be read."
                  : "无法读取所选 HU 候选包"}
              </strong>
              <p>
                {isSetupEnglish()
                  ? "No frequencies or EV are available. You can inspect a separate offline model without changing the selected source."
                  : "当前没有频率或 EV 数据。可查看独立的离线对照，所选来源保持不变。"}
              </p>
              <HuReferenceButton />
              {path.length > 0 && (
                <button type="button" onClick={() => navigate([])}>
                  {isSetupEnglish() ? "Return to root" : "回到起点"}
                </button>
              )}
            </section>
          ) : undefined,
          sourceNote: isSetupEnglish()
            ? candidate
              ? "HU candidate · depth and rake unknown · no grading"
              : "HU 100 bb · assumes no rake · research only"
            : candidate
              ? "研究候选 · 配置未核验 · 不用于评分（深度与抽水未知）"
              : "单挑 100bb · 零抽水假设 · 研究候选，非评分标准",
          nodeTitle: main.error
            ? isSetupEnglish()
              ? "Unavailable"
              : "来源不可用"
            : node?.status === "flop"
              ? "等待翻牌"
              : node?.status === "fold"
                ? "弃牌结束"
                : node?.status === "all-in"
                  ? "全下跟注 · 跑完公共牌"
                  : undefined,
          labelFor: (p) => (p === 0 ? "BB / OOP" : "SB / IP"),
          series,
          rangeError:
            node && other && !pair
              ? "两席参考来源不一致，请重新加载"
              : secondary.error,
          requestRanges: () => setWantBoth(true),
          loadActionLine,
        }}
        rows={node?.items ?? []}
        path={path}
        pathLabels={node?.labels ?? []}
        actor={node?.actor ?? null}
        player={node?.player ?? player ?? 1}
        kind={
          node?.status === "flop"
            ? "chance"
            : node?.status === "decision"
              ? "decision"
              : node
                ? "terminal"
                : "unavailable"
        }
        board={[]}
        pot={node?.potBb ?? null}
        actions={node?.actions ?? []}
        sizeContext={
          node?.potBb != null
            ? {
                potBb: node.potBb,
                investedBb: node.investedBb,
                actor: node.actor,
              }
            : undefined
        }
        evScale={1}
        loading={main.loading || (!node && !main.error)}
        error={main.error}
        hero={hero}
        onInspect={setHero}
        metric={
          node?.status === "decision" && node.player === node.actor
            ? metric
            : "weight"
        }
        onMetric={setMetric}
        onPlayer={(p) => {
          setPlayer(p);
          setHero("");
        }}
        onFilters={() => {}}
        onContinue={(i) => navigate([...path, i])}
        onDepth={(d) => navigate(path.slice(0, d))}
        reportOpen={false}
        chance={node?.status === "flop" ? handoffForm : undefined}
        onRefresh={() => {
          invalidateHandoff();
          reload((x) => x + 1);
        }}
      />
    </section>
  );
}
