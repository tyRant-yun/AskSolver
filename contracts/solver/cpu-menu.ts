// Public frame riverline-current/2, pinned CPU worker postflop_args.rs::list/raise_list.
// This is a CPU syntax envelope, not an admission or GPU capability guarantee.
export const cpuMenuSizeLimit = 8;
export const cpuRaiseCapLimit = 4;
export const cpuPotPctMax = 1000;

export function normalizeCpuRaiseToken(raw: string): string {
  const token = raw.trim().toLowerCase().replace(/％$/, "%").replace(/×$/, "x");
  return ["jam", "all-in", "a"].includes(token) ? "jam" : token;
}

export function encodeCpuMenu(value: string, raising: boolean): string {
  if (!value.trim()) return "-";
  const tokens = value.split(/[,，]/);
  if (tokens.length > cpuMenuSizeLimit)
    throw Error("最多支持 " + cpuMenuSizeLimit + " 档尺度");
  const values = tokens.map((raw) => {
    const t = raising ? normalizeCpuRaiseToken(raw) : raw.trim();
    if (raising && t === "jam") return t;
    const multiple = raising && t.endsWith("x");
    if (!(multiple ? /^\d+(\.\d{1,4})?x$/ : /^\d+(\.\d{1,2})?%$/).test(t))
      throw Error(
        raising
          ? "加注须填跟注后底池百分数（如 60%）、加注至倍数（如 2.5x）或 jam"
          : "下注须填底池百分数（如 42%），不支持固定 bb",
      );
    const v = Math.round(Number(t.slice(0, -1)) * (multiple ? 10000 : 100));
    if (v < 1 || v > cpuPotPctMax * 100 || (multiple && v <= 10000))
      throw Error(
        multiple
          ? "加注至倍数须大于 1 且不超过 10"
          : "百分数须在 0.01% 至 1000% 之间",
      );
    return String(v) + (multiple ? "x" : "");
  });
  if (new Set(values).size !== values.length) throw Error("存在重复尺度");
  return values.join(",");
}
