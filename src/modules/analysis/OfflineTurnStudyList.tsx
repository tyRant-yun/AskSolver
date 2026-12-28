import { Link, useNavigate } from "react-router-dom";
import { studyTerm } from "../../i18n/study-copy";
import { useProductLocale } from "../../i18n/product-locale";
import { physicalFlopKey } from "../../../contracts/solver/offline-turn-source";
import { useEffect, useState } from "react";
import type {
  OfflineTurnCatalog,
  OfflineTurnCatalogEntry,
} from "../../../contracts/solver/offline-turn-source";
import { Board, Icon } from "../../shared/ui";
import { LoadingPlaceholder } from "../../shared/LoadingPlaceholder";
import { scopeLabel, flopKey, versionSummary } from "./archive-display";
import "./archive-source.css";

async function readCatalog(profile: boolean, signal: AbortSignal) {
  const response = await fetch("/api/analysis/offline-turn" + (profile ? "?profile=solutions" : ""), {
    signal,
    cache: "no-store",
  });
  // A workspace without a pinned mount still provides the solutions directory.
  if (!profile && response.status === 404) return { entries: [], skipped: 0 };
  if (!response.ok) throw Error(studyTerm("目录读取失败"));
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
    throw Error(studyTerm("目录格式异常"));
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
          if (item.status === "rejected") failures.push(i ? studyTerm("本机存档目录") : studyTerm("固定解目录"));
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
  const { locale } = useProductLocale();
  const [rank, setRank] = useState("all"),
    [suits, setSuits] = useState("all");
  const navigate = useNavigate();
  const [boardText, setBoardText] = useState("");
  const [lookupError, setLookupError] = useState("");
  const [exactMatch, setExactMatch] = useState<string>();
  const label = (e: OfflineTurnCatalogEntry) =>
    e.label; // Preserve archive names, including user-entered titles in any language.
  const url = (e: OfflineTurnCatalogEntry) =>
    "/solver/real?new=1&offlineStudy=" +
    encodeURIComponent(e.key) +
    (e.profile ? "&offlineProfile=" + e.profile : "");
  function openBoard() {
    setExactMatch(undefined);
    const wanted = physicalFlopKey(boardText);
    if (!wanted) {
      setLookupError(studyTerm("请输入三张合法且不重复的翻牌，例如 2c 7c 8d。"));
      return;
    }
    const matching = entries.filter((e) => flopKey(e) === wanted);
    if (!matching.length) {
      setLookupError(
        failures.length
          ? studyTerm("已读目录中没有这张翻牌，请重试未读目录。")
          : studyTerm("这张翻牌未入库。不会自动换花色或启动求解。"),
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
    navigate(url(matching[0]));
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
        <span>{studyTerm("只读本机存档 · 选牌不会启动求解")}</span>
        <button
          type="button"
          disabled={loading}
          onClick={() => {
            setLookupError("");
            reload();
          }}
        >
          <Icon name="refresh" size={14} />
          {failures.length ? studyTerm("重试读取目录") : studyTerm("刷新离线档案")}
        </button>
      </div>
      {!!failures.length && (
        <p role="alert">
          {failures.join("、")}{studyTerm("读取失败。")}{entries.length > 0 && studyTerm("仅列出已读版本。")}
        </p>
      )}
      {skipped > 0 && <p role="status">{studyTerm("已跳过")}{skipped}{studyTerm("个未完成、无法读取或不兼容的档案。")}</p>}
      <form
        className="rl-library-search"
        onSubmit={(event) => {
          event.preventDefault();
          if (!loading) openBoard();
        }}
      >
        <label htmlFor="offline-physical-flop">{studyTerm("输入翻牌")}</label>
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
        <button type="submit" disabled={loading}>{studyTerm("打开牌面")}</button>
        {lookupError && <p role="alert">{lookupError}</p>}
      </form>
      {exactMatch && (
        <p role="status">{studyTerm("已限定翻牌，请选择下方版本。")}{" "}
          <button
            type="button"
            onClick={() => {
              setExactMatch(undefined);
              setBoardText("");
            }}
          >{studyTerm("清除限定")}</button>
        </p>
      )}
      <div className="rl-library-filters">
        <label>{studyTerm("点数结构")}{" "}
          <select aria-label={studyTerm("点数结构")} value={rank} onChange={(e) => setRank(e.target.value)}>
            <option value="all">{studyTerm("全部")}</option>
            <option value="3">{studyTerm("不成对")}</option>
            <option value="2">{studyTerm("对子")}</option>
            <option value="1">{studyTerm("三条")}</option>
          </select>
        </label>
        <label>{studyTerm("花色结构")}{" "}
          <select aria-label={studyTerm("花色结构")} value={suits} onChange={(e) => setSuits(e.target.value)}>
            <option value="all">{studyTerm("全部")}</option>
            <option value="3">{studyTerm("彩虹")}</option>
            <option value="2">{studyTerm("两色")}</option>
            <option value="1">{studyTerm("单色")}</option>
          </select>
        </label>
        <span aria-live="polite">{loading ? studyTerm("读取目录…") : versionSummary(shown, locale)}</span>
      </div>
      <div className="rl-library-results">
        {loading && <LoadingPlaceholder rows={4}/>}
        {shown.map((e) => {
          const source = e.scope
            ? studyTerm(scopeLabel(e.scope)) + (e.hasNodeLock ? studyTerm(" · 锁定实验") : "")
            : e.key.startsWith("conditional-")
              ? studyTerm("条件转牌与河牌")
              : studyTerm("翻牌与转牌");
          return (
            <Link
              key={(e.profile ?? "local") + ":" + e.key}
              to={url(e)}
              aria-label={label(e) + " · " + e.board.join(" ") + " · " + source}
            >
              <Board cards={e.board} small />
              <span>
                <strong>{label(e)}</strong>
                <small>{source}</small>
              </span>
              <Icon name="chevron" size={16} />
            </Link>
          );
        })}
        {!loading &&
          !shown.length &&
          (entries.length > 0 ? (
            <p>{studyTerm("没有符合当前筛选条件的牌面。")}</p>
          ) : (
            !failures.length && (
              <p>{studyTerm("尚无可读取的档案。请检查本机 solutions 目录或可信研究配置，重启服务后刷新。")}</p>
            )
          ))}
      </div>
    </div>
  );
}
