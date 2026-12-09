import { useMemo, useState } from "react";
import { Board } from "../../shared/ui";
import {
  findExactFlops,
  groupFlopsBySuit,
  type FlopBoardFilter,
} from "./flop-board-catalog";

const pageSize = 12;
const keyOf = (cards: string[]) => cards.join(" ");
const ranks = {
  all: "任意点数结构",
  unpaired: "无对子",
  paired: "对子",
  trips: "三条",
};
const suits = {
  all: "任意花色纹理",
  rainbow: "彩虹",
  two: "双色",
  mono: "单色",
};
const initial: FlopBoardFilter = {
  pattern: "",
  rankShape: "all",
  suitShape: "all",
};
export function HuFlopCatalog({
  disabled,
  onUse,
}: {
  disabled: boolean;
  onUse: (boards: string[][]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState(initial);
  const [page, setPage] = useState(0);
  const [grouped, setGrouped] = useState(false);
  const [expanded, setExpanded] = useState<string>();
  const [picked, setPicked] = useState<string[][]>([]);
  const result = useMemo(
    () => (open ? findExactFlops(filter) : undefined),
    [open, filter],
  );
  const groups = useMemo(
    () =>
      grouped && result && !result.invalid
        ? groupFlopsBySuit(result.boards)
        : [],
    [grouped, result],
  );
  const activeGroup = groups.find((group) => group.key === expanded);
  const count = grouped ? groups.length : (result?.boards.length ?? 0);
  const start = page * pageSize;
  const keys = new Set(picked.map(keyOf));
  const setCatalogPage = (next: number) => {
    setPage(next);
    setExpanded(undefined);
  };
  const chooseBoard = (cards: string[]) => {
    const key = keyOf(cards),
      chosen = keys.has(key);
    return (
      <button
        key={key}
        type="button"
        aria-label={"选择候选 " + key}
        aria-pressed={chosen}
        disabled={disabled || (!chosen && picked.length >= 4)}
        onClick={() =>
          setPicked((current) => {
            if (current.some((board) => keyOf(board) === key))
              return current.filter((board) => keyOf(board) !== key);
            return current.length < 4 ? [...current, cards] : current;
          })
        }
      >
        <Board cards={cards} small />
      </button>
    );
  };
  const update = (patch: Partial<FlopBoardFilter>) => {
    setFilter((current) => ({ ...current, ...patch }));
    setCatalogPage(0);
  };
  return (
    <details
      className="hu-flop-catalog"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>浏览 52 张牌的精确翻牌</summary>
      {open && (
        <section aria-label="精确翻牌目录">
          <p>
            22,100
            张物理翻牌可按点数和花色找。此处不代表已解或有范围覆盖，不按同构替换；覆盖须另点「检查候选翻牌」。
          </p>
          <div className="hu-report-options">
            <select
              aria-label="目录视图"
              value={grouped ? "suits" : "physical"}
              onChange={(e) => {
                setGrouped(e.target.value === "suits");
                setCatalogPage(0);
              }}
            >
              <option value="physical">实际牌面</option>
              <option value="suits">按花色同构分组</option>
            </select>
            <input
              type="search"
              aria-label="搜索翻牌点数或牌码"
              placeholder="QQJ 或 2c 3d 7h"
              maxLength={30}
              value={filter.pattern}
              onChange={(e) => update({ pattern: e.target.value })}
            />
            <select
              aria-label="目录点数结构"
              value={filter.rankShape}
              onChange={(e) =>
                update({
                  rankShape: e.target.value as FlopBoardFilter["rankShape"],
                })
              }
            >
              {Object.entries(ranks).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
            <select
              aria-label="目录花色纹理"
              value={filter.suitShape}
              onChange={(e) =>
                update({
                  suitShape: e.target.value as FlopBoardFilter["suitShape"],
                })
              }
            >
              {Object.entries(suits).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          {grouped && (
            <p>
              仅按花色重新着色归类。展开组后选择实际牌面；代表图示不代表已解，也不会给组内其他牌面复用策略。
            </p>
          )}
          {result?.invalid ? (
            <p role="alert">
              请输入最多三个点数或牌码，例如 QQJ 或 Qh Qs
              Js；不能重复写同一张牌。
            </p>
          ) : (
            <p className="hu-flop-catalog-count" aria-live="polite">
              {count === 0
                ? "没有匹配的物理翻牌。可放宽点数或花色筛选。"
                : "匹配 " +
                  count.toLocaleString("en-US") +
                  (grouped
                    ? " 组 · " +
                      (result?.boards.length ?? 0).toLocaleString("en-US") +
                      " 面 · 显示 "
                    : " 面 · 显示 ") +
                  (start + 1) +
                  "–" +
                  Math.min(start + pageSize, count)}
            </p>
          )}
          {picked.length > 0 && (
            <div
              className="hu-report-options hu-flop-catalog-picked"
              role="group"
              aria-label="目录已选牌面"
            >
              {picked.map((board) => (
                <button
                  key={keyOf(board)}
                  type="button"
                  disabled={disabled}
                  aria-label={"移除候选 " + keyOf(board)}
                  onClick={() =>
                    setPicked(
                      picked.filter((item) => keyOf(item) !== keyOf(board)),
                    )
                  }
                >
                  {keyOf(board)} ×
                </button>
              ))}
            </div>
          )}
          <div className="hu-flop-catalog-grid">
            {grouped
              ? groups.slice(start, start + pageSize).map((group) => (
                  <button
                    key={group.key}
                    className="hu-flop-catalog-orbit-button"
                    type="button"
                    aria-label={
                      "同构组 " +
                      keyOf(group.representative) +
                      "，匹配 " +
                      group.members.length +
                      " / " +
                      group.size +
                      " 面"
                    }
                    aria-expanded={expanded === group.key}
                    onClick={() =>
                      setExpanded(
                        expanded === group.key ? undefined : group.key,
                      )
                    }
                  >
                    <Board cards={group.representative} small />
                    <span>
                      {group.members.length} / {group.size} 面
                    </span>
                  </button>
                ))
              : result?.boards
                  .slice(start, start + pageSize)
                  .map(({ cards }) => chooseBoard(cards))}
          </div>
          {activeGroup && (
            <section
              className="hu-flop-catalog-orbit"
              aria-label="组内匹配牌面"
            >
              <p>
                组内匹配 {activeGroup.members.length} / {activeGroup.size} 面 ·
                请选择具体牌面
              </p>
              <div className="hu-flop-catalog-grid">
                {activeGroup.members.map(({ cards }) => chooseBoard(cards))}
              </div>
            </section>
          )}
          <div className="hu-report-options">
            <button
              type="button"
              disabled={page === 0}
              onClick={() => setCatalogPage(page - 1)}
            >
              上一页候选
            </button>
            <button
              type="button"
              disabled={start + pageSize >= count}
              onClick={() => setCatalogPage(page + 1)}
            >
              下一页候选
            </button>
            <span aria-live="polite">目录已选 {picked.length} / 4 面</span>
            <button
              type="button"
              disabled={picked.length === 0}
              onClick={() => setPicked([])}
            >
              清空目录选择
            </button>
            <button
              type="button"
              disabled={disabled || picked.length === 0}
              onClick={() => {
                onUse(picked);
                setOpen(false);
              }}
            >
              替换为所选候选
            </button>
          </div>
        </section>
      )}
    </details>
  );
}
