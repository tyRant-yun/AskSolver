import { setupLabel } from "../../i18n/study-setup";
import { useEffect, useRef, useState } from "react";
import { callAnalysis, connectAnalysis } from "./client";
import type { RealTool } from "./real-domain";
import { rangeText } from "./range-text";
import s from "./RangeInput.module.css";

export type RangePresetSummary = { name: string; combos: number };
export type RangePreset = { name: string; weights: Record<string, number> };

// Both seats stay mounted. Invalidate summaries after a successful save,
// while leaving the workspace service in charge of the preset contents.
const changes = new EventTarget();

async function call<T>(tool: RealTool, input = {}) {
  return (await callAnalysis<T>(await connectAnalysis(), tool, input)).data;
}

export function RangePresetControls({
  weights,
  onLoad,
}: {
  weights: Record<string, number>;
  onLoad: (v: Record<string, number>) => void;
}) {
  const [name, setName] = useState("");
  const [presets, setPresets] = useState<RangePresetSummary[]>([]);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const request = useRef(0);
  const draft = rangeText(weights);
  useEffect(
    () => () => {
      request.current++;
    },
    [draft],
  );
  useEffect(() => {
    let lookup = 0;
    function refresh() {
      const index = ++lookup;
      void call<RangePresetSummary[]>("real_range_presets")
        .then((list) => {
          if (index === lookup) setPresets(list);
        })
        .catch((e) => {
          if (index === lookup) setMessage(String(e));
        });
    }
    refresh();
    changes.addEventListener("saved", refresh);
    return () => {
      lookup++;
      changes.removeEventListener("saved", refresh);
    };
  }, []);

  async function save() {
    setSaving(true);
    setMessage("");
    try {
      await call<RangePresetSummary>("real_range_preset_save", {
        name,
        weights,
      });
      changes.dispatchEvent(new Event("saved"));
      setMessage(setupLabel("范围预设已保存至工作区"));
    } catch (e) {
      setMessage(String(e));
    } finally {
      setSaving(false);
    }
  }
  async function load(name: string) {
    const index = ++request.current;
    setMessage("");
    try {
      const preset = await call<RangePreset>("real_range_preset_get", { name });
      if (index === request.current) onLoad(preset.weights);
    } catch (e) {
      if (index === request.current) setMessage(String(e));
    }
  }
  return (
    <div className={s.presets}>
      <strong>{setupLabel("工作区预设 · ")}{presets.length}</strong>
      <select
        aria-label={setupLabel("加载范围预设")}
        title={setupLabel("加载命名预设")}
        value=""
        onChange={(e) => {
          if (e.target.value) void load(e.target.value);
        }}
      >
        <option value="">{setupLabel("载入…")}</option>
        {presets.map((v) => (
          <option key={v.name}>{v.name}</option>
        ))}
      </select>
      <input
        aria-label={setupLabel("范围预设名称")}
        placeholder={setupLabel("预设名称")}
        maxLength={80}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <button disabled={saving || !name.trim()} onClick={() => void save()}>{setupLabel("保存命名范围预设")}</button>
      {message && <div role="status">{message}</div>}
    </div>
  );
}
