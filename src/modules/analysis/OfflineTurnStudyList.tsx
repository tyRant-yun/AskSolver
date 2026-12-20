import { physicalFlopKey } from "../../../contracts/solver/offline-turn-source";
import { useEffect, useState } from "react";
import type {
  OfflineTurnCatalog,
  OfflineTurnCatalogEntry,
} from "../../../contracts/solver/offline-turn-source";
import { Board, Icon } from "../../shared/ui";
import { scopeLabel, flopKey, versionSummary } from "./archive-display";
import "./archive-source.css";

async function readCatalog(profile: boolean, signal: AbortSignal) {
  const response = await fetch("/api/analysis/offline-turn" + (profile ? "?profile=solutions" : ""), {
    signal,
    cache: "no-store",
  });
  // A workspace without a pinned mount still provides the solutions directory.
  if (!profile && response.status === 404) return { entries: [], skipped: 0 };
  if (!response.ok) throw Error("目录读取失败");
  const catalog: OfflineTurnCatalog = await response.json();
  if (
    !Array.isArray(catalog.entries) ||
    catalog.entries.some(
      (e) =>
        typeof e?.key !== "string" ||
        typeof e.label !== "string" ||
        !Array.isArray(e.board) ||
        !physicalFlopKey(e.board.slice(0, 3).join("")),
    )
  )
    throw Error("目录格式异常");
  return catalog;
}

export function useOfflineTurnCatalog(enabled = true) {
  const [scan, requestScan] = useState(0);
  const [result, setResult] = useState<{
    scan: number;
    entries: OfflineTurnCatalogEntry[];
    skipped: number;
    failures: string[];
  }>();
  const loading = result?.scan !== scan;
  useEffect(() => {
    if (!enabled || !loading) return;
    const abort = new AbortController();
    void Promise.allSettled([readCatalog(false, abort.signal), readCatalog(true, abort.signal)]).then(
      (results) => {
        if (abort.signal.aborted) return;
        const entries: OfflineTurnCatalogEntry[] = [];
        const failures: string[] = [];
        let skipped = 0;
        results.forEach((item, i) => {
          if (item.status === "rejected") failures.push(i ? "本机存档目录" : "固定解目录");
          else {
            entries.push(...item.value.entries);
            skipped += item.value.skipped ?? 0;
          }
        });
        setResult({ scan, entries, skipped, failures });
      },
    );
    return () => abort.abort();
  }, [enabled, loading, scan]);
  return {
    entries: loading ? [] : result.entries,
    skipped: loading ? 0 : result.skipped,
    failures: loading ? [] : result.failures,
    loading,
    reload: () => requestScan((x) => x + 1),
  };
}

const classify = (board: string[]) => ({
  rank: new Set(board.map((card) => card[0])).size,
  suits: new Set(board.map((card) => card[1])).size,
});

export function OfflineTurnStudyList({
  entries,
  skipped,
  reload,
  failures,
  loading,
}: ReturnType<typeof useOfflineTurnCatalog>) {
  const [rank, setRank] = useState("all"),
    [suits, setSuits] = useState("all");
  const [boardText, setBoardText] = useState("");
  const [lookupError, setLookupError] = useState("");
  const [exactMatch, setExactMatch] = useState<string>();
  const label = (e: OfflineTurnCatalogEntry) =>
    e.profile === "solutions"
      ? e.label.replace(/GPU ([0-9]+) rounds/, "GPU 动态树 · $1 轮").replace("Offline study", "外部离线研究")
      : e.label;
  const url = (e: OfflineTurnCatalogEntry) =>
    "/solver/real?new=1&offlineStudy=" +
    encodeURIComponent(e.key) +
    (e.profile ? "&offlineProfile=" + e.profile : "");
  function openBoard() {
    setExactMatch(undefined);
    const wanted = physicalFlopKey(boardText);
    if (!wanted) {
      setLookupError("请输入三张合法且不重复的翻牌，例如 2c 7c 8d。");
      return;
    }
    const matching = entries.filter((e) => flopKey(e) === wanted);
    if (!matching.length) {
      setLookupError(
        failures.length
          ? "已读目录中没有这张翻牌，请重试未读目录。"
          : "这张翻牌未入库。不会自动换花色或启动求解。",
      );
      return;
    }
    if (matching.length > 1 || failures.length) {
      setExactMatch(wanted);
      setRank("all");
      setSuits("all");
      setLookupError("");
      return;
    }
    location.assign(url(matching[0]));
  }
  const shown = entries.filter((entry) => {
    const r = classify(entry.board.slice(0, 3));
    return (
      (!exactMatch || flopKey(entry) === exactMatch) &&
      (rank === "all" || Number(rank) === r.rank) &&
      (suits === "all" || Number(suits) === r.suits)
    );
  });
  return (
    <div className="rl-library">
      <div className="rl-library-tools">
        <span>只读本机存档 · 选牌不会启动求解</span>
        <button
          type="button"
          disabled={loading}
          onClick={() => {
            setLookupError("");
            reload();
          }}
        >
          <Icon name="refresh" size={14} />
          {failures.length ? "重试读取目录" : "刷新离线档案"}
        </button>
      </div>
      {!!failures.length && (
        <p role="alert">
          {failures.join("、")}读取失败。{entries.length > 0 && "仅列出已读版本。"}
        </p>
      )}
      {skipped > 0 && <p role="status">已跳过 {skipped} 个未完成、无法读取或不兼容的档案。</p>}
      <form
        className="rl-library-search"
        onSubmit={(event) => {
          event.preventDefault();
          if (!loading) openBoard();
        }}
      >
        <label htmlFor="offline-physical-flop">输入翻牌</label>
        <input
          id="offline-physical-flop"
          placeholder="2c 7c 8d"
          value={boardText}
          maxLength={24}
          onChange={(event) => {
            setBoardText(event.target.value);
            setExactMatch(undefined);
            setLookupError("");
          }}
        />
        <button type="submit" disabled={loading}>
          打开牌面
        </button>
        {lookupError && <p role="alert">{lookupError}</p>}
      </form>
      {exactMatch && (
        <p role="status">
          已限定翻牌，请选择下方版本。{" "}
          <button
            type="button"
            onClick={() => {
              setExactMatch(undefined);
              setBoardText("");
            }}
          >
            清除限定
          </button>
        </p>
      )}
      <div className="rl-library-filters">
        <label>
          点数结构{" "}
          <select aria-label="点数结构" value={rank} onChange={(e) => setRank(e.target.value)}>
            <option value="all">全部</option>
            <option value="3">不成对</option>
            <option value="2">对子</option>
            <option value="1">三条</option>
          </select>
        </label>
        <label>
          花色结构{" "}
          <select aria-label="花色结构" value={suits} onChange={(e) => setSuits(e.target.value)}>
            <option value="all">全部</option>
            <option value="3">彩虹</option>
            <option value="2">两色</option>
            <option value="1">单色</option>
          </select>
        </label>
        <span aria-live="polite">{loading ? "读取目录…" : versionSummary(shown)}</span>
      </div>
      <div className="rl-library-results">
        {shown.map((e) => {
          const source = e.scope
            ? scopeLabel(e.scope) + (e.hasNodeLock ? " · 锁定实验" : "")
            : e.key.startsWith("conditional-")
              ? "条件转牌与河牌"
              : "翻牌与转牌";
          return (
            <a
              key={(e.profile ?? "local") + ":" + e.key}
              href={url(e)}
              aria-label={label(e) + " · " + e.board.join(" ") + " · " + source}
            >
              <Board cards={e.board} small />
              <span>
                <strong>{label(e)}</strong>
                <small>{source}</small>
              </span>
              <Icon name="chevron" size={16} />
            </a>
          );
        })}
        {!loading &&
          !shown.length &&
          (entries.length > 0 ? (
            <p>没有符合当前筛选条件的牌面。</p>
          ) : (
            !failures.length && (
              <p>尚无可读取的档案。请检查本机 solutions 目录或可信研究配置，重启服务后刷新。</p>
            )
          ))}
      </div>
    </div>
  );
}
