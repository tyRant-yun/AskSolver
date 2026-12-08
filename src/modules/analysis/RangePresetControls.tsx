import { useEffect, useState } from "react";
import { callAnalysis, connectAnalysis } from "./client";
import type { RealTool } from "./real-domain";
export type RangePreset = { name: string; weights: Record<string, number> };
export function RangePresetControls({
  weights,
  onLoad,
}: {
  weights: Record<string, number>;
  onLoad: (v: Record<string, number>) => void;
}) {
  const [name, setName] = useState("");
  const [presets, setPresets] = useState<RangePreset[]>([]);
  const [message, setMessage] = useState("");
  async function call<T>(tool: RealTool, input = {}) {
    return (await callAnalysis<T>(await connectAnalysis(), tool, input)).data;
  }
  useEffect(() => {
    let active = true;
    call<RangePreset[]>("real_range_presets")
      .then((v) => {
        if (active) setPresets(v);
      })
      .catch((e) => {
        if (active) setMessage(String(e));
      });
    return () => {
      active = false;
    };
  }, []);
  return (
    <div>
      <label>
        预设名称{" "}
        <input
          aria-label="范围预设名称"
          maxLength={80}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <button
        disabled={!name.trim()}
        onClick={() =>
          void call<RangePreset[]>("real_range_preset_save", { name, weights })
            .then((v) => {
              setPresets(v);
              setMessage("范围预设已保存至工作区");
            })
            .catch((e) => setMessage(String(e)))
        }
      >
        保存命名范围预设
      </button>
      <select
        aria-label="加载范围预设"
        value=""
        onChange={(e) => {
          const p = presets.find((v) => v.name === e.target.value);
          if (p) onLoad(p.weights);
        }}
      >
        <option value="">加载命名预设</option>
        {presets.map((v) => (
          <option key={v.name}>{v.name}</option>
        ))}
      </select>
      {message && <p role="status">{message}</p>}
    </div>
  );
}
