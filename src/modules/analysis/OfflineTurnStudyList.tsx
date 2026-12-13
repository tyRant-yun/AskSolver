import { physicalFlopKey } from "../../../contracts/solver/offline-turn-source";
import { useEffect, useState } from "react";
import type {
  OfflineTurnCatalog,
  OfflineTurnCatalogEntry,
} from "../../../contracts/solver/offline-turn-source";
import { Card } from "../../shared/ui";
import s from "./StudyLibraryPanel.module.css";

export function useOfflineTurnCatalog() {
  const [entries,setEntries]=useState<OfflineTurnCatalogEntry[]>([]);
  const [dropEnabled,setDropEnabled]=useState(false);
  const [skipped,setSkipped]=useState(0);
  const [scan,requestScan]=useState(0);
  useEffect(()=>{
    const abort=new AbortController();
    const read=async (query:string) => {
      try{
        const r=await fetch("/api/analysis/offline-turn"+query,{signal:abort.signal,cache:"no-store"});
        return r.ok ? await r.json() as OfflineTurnCatalog : undefined;
      }catch{return undefined;}
    };
    void Promise.all([read(""),read("?profile=solutions")]).then(([pinned,drop])=>{
      if(abort.signal.aborted)return;
      setEntries([...(pinned?.entries??[]),...(drop?.entries??[])]);
      setDropEnabled(drop?.scope==="turn-only");
      setSkipped(drop?.skipped??0);
    });
    return ()=>abort.abort();
  },[scan]);
  return {entries,dropEnabled,skipped,reload:()=>requestScan(x=>x+1)};
}

const classify = (board: string[]) => ({
  rank: new Set(board.map((card) => card[0])).size,
  suits: new Set(board.map((card) => card[1])).size,
});

export function OfflineTurnStudyList({
  entries,dropEnabled,skipped,reload,
}: {
  entries: OfflineTurnCatalogEntry[];
  dropEnabled:boolean;
  skipped:number;
  reload:()=>void;
}) {
  const [rank, setRank] = useState("all"),
    [suits, setSuits] = useState("all");
  const [boardText, setBoardText] = useState("");
  const [lookupError, setLookupError] = useState("");
  const [exactMatch,setExactMatch]=useState<string>();
  const label=(e:OfflineTurnCatalogEntry) => e.profile==="solutions" ? e.label.replace(/GPU ([0-9]+) rounds/,"GPU 动态树 · $1 轮").replace("Offline study","外部离线研究") : e.label;
  const url=(e:OfflineTurnCatalogEntry) =>
    "/solver/real?new=1&offlineStudy="+encodeURIComponent(e.key)+(e.profile?"&offlineProfile="+e.profile:"");
  function openBoard() {
    const wanted = physicalFlopKey(boardText);
    if (!wanted) {
      setLookupError("请输入三张合法且不重复的翻牌，例如 2c 7c 8d。");
      return;
    }
    const matching = entries.filter(
      (e) => physicalFlopKey(e.board.slice(0,3).join("")) === wanted,
    );
    if (!matching.length) {
      setLookupError("这张翻牌未入库。不会自动换花色或启动求解。");
      return;
    }
    if(matching.length>1){
      setExactMatch(wanted);setRank("all");setSuits("all");
      setLookupError("同一翻牌有多个已解版本，请选择下方对应的研究卡片。");
      return;
    }
    location.assign(url(matching[0]));
  }
  const shown = entries.filter((entry) => {
    const r = classify(entry.board.slice(0,3));
    return (
      (!exactMatch || physicalFlopKey(entry.board.slice(0,3).join(""))===exactMatch) &&
      (rank === "all" || Number(rank) === r.rank) &&
      (suits === "all" || Number(suits) === r.suits)
    );
  });
  return (
    <>
      <p>只读已解牌面。可查翻牌与转牌，选择河牌后会提示重新求解。</p>
      {dropEnabled && (
        <div className={s.offlineFilters}>
          <button type="button" onClick={reload}>刷新离线档案</button>
          <span>从产品旁的 solutions 文件夹读取；不会自动求解。</span>
          {skipped>0 && <small>{skipped} 个未完成或不兼容的档案已忽略。</small>}
        </div>
      )}
      <form
        className={s.offlineFilters}
        onSubmit={(event) => {
          event.preventDefault();
          openBoard();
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
        <button type="submit">打开牌面</button>
        {lookupError && <p role="alert">{lookupError}</p>}
      </form>
      <div className={s.offlineFilters}>
        <label>
          点数结构{" "}
          <select
            aria-label="点数结构"
            value={rank}
            onChange={(e) => setRank(e.target.value)}
          >
            <option value="all">全部</option>
            <option value="3">不成对</option>
            <option value="2">对子</option>
            <option value="1">三条</option>
          </select>
        </label>
        <label>
          花色结构{" "}
          <select
            aria-label="花色结构"
            value={suits}
            onChange={(e) => setSuits(e.target.value)}
          >
            <option value="all">全部</option>
            <option value="3">彩虹</option>
            <option value="2">两色</option>
            <option value="1">单色</option>
          </select>
        </label>
        <span aria-live="polite">{shown.length} 个牌面</span>
      </div>
      <div className={s.offlineLibraryCards}>
        {shown.map((e) => (
          <a
            key={(e.profile??"local")+":"+e.key}
            href={url(e)}
            aria-label={label(e) + " · " + e.board.join(" ")}
          >
            {e.board.map((c) => (
              <Card key={c} card={c} small />
            ))}{" "}
            <strong>{label(e)}</strong>
          </a>
        ))}
        {!shown.length && <p>没有符合两个筛选条件的牌面。</p>}
      </div>
    </>
  );
}
