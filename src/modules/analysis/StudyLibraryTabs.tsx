import { OfflineTurnStudyList, useOfflineTurnCatalog } from "./OfflineTurnStudyList";
import { useEffect, useState, type ReactNode } from "react";
import { studyTemplates, type StudyTemplate } from "./study-templates";
import { callAnalysis, connectAnalysis } from "./client";
import type { RangePreset, RangePresetSummary } from "./RangePresetControls";
export function StudyLibraryTabs({
  sources,
  saved,
  onTemplate,
  onPreset,
  examples,
}: {
  sources: ReactNode;
  saved: ReactNode;
  examples: ReactNode;
  onTemplate: (t: StudyTemplate) => void;
  onPreset: (player: "oop" | "ip", weights: Record<string, number>) => void;
}) {
  const offline = useOfflineTurnCatalog();
  const [tab, setTab] = useState("sources"),
    [presets, setPresets] = useState<RangePresetSummary[]>([]),
    [player, setPlayer] = useState<"oop" | "ip">("oop"),
    [error, setError] = useState("");
  useEffect(() => {
    if (tab !== "mine") return;
    let active = true;
    void (async () => {
      const r = await callAnalysis<RangePresetSummary[]>(
        await connectAnalysis(),
        "real_range_presets",
      );
      if (active) setPresets(r.data);
    })().catch((e) => {
      if (active) setError(String(e));
    });
    return () => {
      active = false;
    };
  }, [tab]);
  async function load(name: string) {
    try {
      const r = await callAnalysis<RangePreset>(
        await connectAnalysis(),
        "real_range_preset_get",
        { name },
      );
      onPreset(player, r.data.weights);
    } catch (e) {
      setError(String(e));
    }
  }
  return (
    <>
      <nav role="tablist" aria-label="研究来源类型">
        {[
          ["sources", "来源场景"],
          ["templates", "研究模板"],
          ["mine", "我的研究 / 范围"],
          ...(offline.entries.length || offline.dropEnabled ? [["local-turn", "本机离线解库"]] : []),
        ].map(([v, title]) => (
          <button
            key={v}
            role="tab"
            aria-selected={tab === v}
            onClick={() => {
              setTab(v);
              if(v==="local-turn") offline.reload();
            }}
          >
            {title}
          </button>
        ))}
      </nav>
      <div hidden={tab !== "sources"}>{sources}</div>
      {tab === "local-turn" && <OfflineTurnStudyList {...offline}/>}
      <div hidden={tab !== "templates"}>
        <p>模板只提供研究输入，策略和EV须真实求解。选择后可修改。</p>
        <div className="study-template-cards">
          {studyTemplates.map((t) => (
            <button key={t.id} onClick={() => onTemplate(t)}>
              <strong>{t.name}</strong>
              <span>{t.description}</span>
            </button>
          ))}
        </div>
        <details>
          <summary>其他已有输入模板</summary>
          {examples}
        </details>
      </div>
      <div hidden={tab !== "mine"}>
        <h3>我的范围</h3>
        <label>
          载入到
          <select
            aria-label="范围预设目标"
            value={player}
            onChange={(e) => setPlayer(e.target.value === "ip" ? "ip" : "oop")}
          >
            <option value="oop">OOP</option>
            <option value="ip">IP</option>
          </select>
        </label>
        {presets.length ? (
          presets.map((p) => (
            <button key={p.name} onClick={() => void load(p.name)}>
              {p.name} · 原始{p.combos}组合
            </button>
          ))
        ) : (
          <p>尚无个人范围；可直接使用研究模板，在范围编辑中保存自己的预设。</p>
        )}
        {error && <p role="alert">{error}</p>}
        {saved}
      </div>
    </>
  );
}
