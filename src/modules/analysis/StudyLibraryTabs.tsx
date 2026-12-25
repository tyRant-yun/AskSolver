import { setupDiagnostic } from "../../i18n/study-setup";
import { studyTerm, studyText } from "../../i18n/study-copy";
import { useProductLocale } from "../../i18n/product-locale";
import {TrialLibrary} from "./StudyFiles";
import { OfflineTurnStudyList, useOfflineTurnCatalog } from "./OfflineTurnStudyList";
import { useEffect, useState, type ReactNode } from "react";
import { studyTemplates, type StudyTemplate } from "./study-templates";
import { callAnalysis, connectAnalysis } from "./client";
import type { RangePreset, RangePresetSummary } from "./RangePresetControls";
export function StudyLibraryTabs({
  openGpu,
  sources,
  saved,
  onTemplate,
  onPreset,
  examples,
}: {
  openGpu?: (key: import('./gpu-adapter').ResidentKey) => void;
  sources: ReactNode;
  saved: ReactNode;
  examples: ReactNode;
  onTemplate: (t: StudyTemplate) => void;
  onPreset: (player: "oop" | "ip", weights: Record<string, number>) => void;
}) {
  const { t } = useProductLocale();
  const [tab, setTab] = useState("library"),
    [presets, setPresets] = useState<RangePresetSummary[]>([]),
    [player, setPlayer] = useState<"oop" | "ip">("oop"),
    [error, setError] = useState("");
  const offline = useOfflineTurnCatalog(tab === "local-turn");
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
      <nav role="tablist" aria-label={t("sourceType")}>
        {[
          ["library",t("library")],
          ["sources", t("sources")],
          ["templates", t("templates")],
          ["mine", t("myStudies")],
          ["local-turn", t("boardLookup")],
        ].map(([v, title]) => (
          <button
            key={v}
            role="tab"
            aria-selected={tab === v}
            onClick={() => {
              setTab(v);
            }}
          >
            {title}
          </button>
        ))}
      </nav>
      {tab==="library"&&<TrialLibrary openGpu={openGpu}/>}
      <div hidden={tab !== "sources"}>{sources}</div>
      {tab === "local-turn" && <OfflineTurnStudyList {...offline}/>}
      <div hidden={tab !== "templates"}>
        <div className="study-template-cards">
          {studyTemplates.map((t) => (
            <button key={t.id} onClick={() => onTemplate(t)}>
              <strong>{studyTerm(t.name)}</strong>
              <span>{studyTerm(t.description)}</span>
            </button>
          ))}
        </div>
        <details>
          <summary>{studyText("otherInputTemplates")}</summary>
          {examples}
        </details>
      </div>
      <div hidden={tab !== "mine"}>
        <h3>{studyText("myRanges")}</h3>
        <label>{studyText("loadInto")}<select
            aria-label={studyText("rangePresetTarget")}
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
              {p.name}{studyText("original")}{p.combos}{studyText("combos2")}</button>
          ))
        ) : (
          <p>{studyText("noRangePresetsYet")}</p>
        )}
        {error && <p role="alert">{setupDiagnostic(error)}</p>}
        {saved}
      </div>
    </>
  );
}
