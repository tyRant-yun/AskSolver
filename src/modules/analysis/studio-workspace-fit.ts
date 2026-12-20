import { useEffect, useState } from "react";
import { callAnalysis, connectAnalysis } from "./client.ts";
import type { RangePreset, RangePresetSummary } from "./RangePresetControls";
import { prepareOpeningCalls } from "./studio-adjustment.ts";
import { validateRanges } from "./studio-line.ts";
import { sixSeats, type SixSeat, type StudioData } from "./studio-session.ts";

const group = " · 6M 100 · ";
const openName = (seat: string) => group + seat + " 首入加注 ";
const reply = (seat: string, size: string) =>
  group + "BB 面对 " + seat + " " + size + " · ";

// Resolve by exact names. An ambiguous source or multiple sizes for a
// peer must not get silently combined into the same decision.
export function openingPeers(
  names: string[],
  first: SixSeat,
  open: string,
  three: string,
) {
  const suffix = openName(first) + open;
  const matches = names.filter((n) => n.endsWith(suffix));
  if (matches.length !== 1) return [];
  const source = matches[0].slice(0, -suffix.length);
  const active = source + reply(first, open);
  if (
    !source ||
    !names.includes(active + "跟注") ||
    !names.includes(active + "3-bet 至 " + three)
  )
    return [];
  return sixSeats.flatMap((seat) => {
    if (seat === first || seat === "BB") return [];
    const prefix = source + openName(seat);
    const starts = names.filter((n) => n.startsWith(prefix));
    if (starts.length !== 1) return [];
    const size = starts[0].slice(prefix.length);
    const node = source + reply(seat, size);
    const call = node + "跟注";
    const raise = node + "3-bet 至 ";
    const raises = names.filter((n) => n.startsWith(raise));
    if (!names.includes(call) || raises.length !== 1) return [];
    const amount = raises[0].slice(raise.length);
    if (
      ![size, amount].every((x) => /^\d+(\.\d{1,2})?$/.test(x)) ||
      Number(size) < 2 ||
      Number(amount) < 2 * Number(size) - 1 ||
      Number(amount) >= 100
    )
      return [];
    return [{ call, three: raises[0] }];
  });
}

async function read(first: SixSeat, open: string, three: string) {
  const session = await connectAnalysis();
  const { data } = await callAnalysis<RangePresetSummary[]>(
    session,
    "real_range_presets",
  );
  const peers = openingPeers(
    data.map((d) => d.name),
    first,
    open,
    three,
  );
  if (peers.length < 3) return;
  async function get(name: string) {
    const result = await callAnalysis<RangePreset>(
      session,
      "real_range_preset_get",
      { name },
    );
    if (result.data.name !== name || result.revision !== session.revision)
      throw Error("工作区已变化");
    return result.data.weights;
  }
  const samples = await Promise.all(
    peers.map(async (p) => {
      const [call, three] = await Promise.all([get(p.call), get(p.three)]);
      return validateRanges({
        open: {},
        call,
        three,
        defend: {},
        four: {},
        last: {},
      });
    }),
  );
  return prepareOpeningCalls(
    samples.filter((s) =>
      [s.call, s.three].every((w) => Object.values(w).some((v) => v > 0)),
    ),
  );
}

export function useWorkspaceFit({ pair, sizes, reference }: StudioData) {
  const first =
    pair?.[1] === "BB" &&
    sizes.stack === "100" &&
    reference === "工作区位置预设"
      ? pair[0]
      : undefined;
  const { open, three } = sizes;
  const key = first ? JSON.stringify([first, open, three]) : "";
  const [result, setResult] = useState<{
    key: string;
    fit?: ReturnType<typeof prepareOpeningCalls>;
    failed?: boolean;
  }>();
  useEffect(() => {
    if (!first) {
      setResult(undefined);
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      void read(first, open, three).then(
        (fit) => {
          if (active) setResult({ key, fit });
        },
        () => {
          if (active) setResult({ key, failed: true });
        },
      );
    }, 120);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [first, open, three, key]);
  return {
    loading: !!key && result?.key !== key,
    fit: result?.key === key ? result.fit : undefined,
    failed: result?.key === key && result.failed,
  };
}
