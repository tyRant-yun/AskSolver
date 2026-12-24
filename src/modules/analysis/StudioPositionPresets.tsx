import { setupLabel } from "../../i18n/study-setup";
import { useState, useEffect } from "react";
import type { RangePreset, RangePresetSummary } from "./RangePresetControls";
import { connectAnalysis, callAnalysis } from "./client";
import { validateRanges, type Ranges } from "./studio-line";
import { type Pair, type StudioData } from "./studio-session";

// Only suggest named workspace ranges with an exact position, stack and
// sizing match. Different sources and ambiguous matches stay in manual import.
export function StudioPositionPresets({
  pair,
  sizes,
  disabled,
  onApply,
}: {
  pair: Pair;
  sizes: StudioData["sizes"];
  disabled: boolean;
  onApply: (ranges: Ranges) => void;
}) {
  const [proposal, setProposal] = useState<{
    ranges: Ranges;
    names: string[];
    source: string;
  }>();
  const [first, second] = pair;
  useEffect(() => {
    let current = true;
    async function read() {
      const session = await connectAnalysis();
      const { data } = await callAnalysis<RangePresetSummary[]>(
        session,
        "real_range_presets",
      );
      const prefix = " · 6M " + sizes.stack + " · ";
      const open = prefix + first + setupLabel(" 首入加注 ") + sizes.open;
      const matches = data.filter((x) => x.name.endsWith(open));
      if (matches.length !== 1) return;
      const source = matches[0].name.slice(0, -open.length);
      const reply =
        source + prefix + second + setupLabel(" 面对 ") + first + " " + sizes.open + " · ";
      const targets = {
        open: matches[0].name,
        call: reply + setupLabel("跟注"),
        three: reply + setupLabel("3-bet 至 ") + sizes.three,
      };
      const ranges: Ranges = {
        open: {},
        call: {},
        three: {},
        defend: {},
        four: {},
        last: {},
      };
      const names: string[] = [];
      for (const k of ["open", "call", "three"] as const) {
        const name = targets[k];
        if (!current || !data.some((x) => x.name === name)) continue;
        const res = await callAnalysis<RangePreset>(
          session,
          "real_range_preset_get",
          { name },
        );
        if (res.data.name !== name) return;
        ranges[k] = res.data.weights;
        names.push(name);
      }
      if (current)
        setProposal({ ranges: validateRanges(ranges), names, source });
    }
    void read().catch(() => {
      /* Manual entry remains available offline. */
    });
    return () => {
      current = false;
    };
  }, [first, second, sizes.stack, sizes.open, sizes.three]);
  return proposal ? (
    <button
      type="button"
      disabled={disabled}
      title={proposal.names.join("\n")}
      onClick={() => onApply(proposal.ranges)}
    >{setupLabel("载入 ")}{proposal.source}{setupLabel(" 位置预设 · ")}{proposal.names.length}
    </button>
  ) : null;
}
