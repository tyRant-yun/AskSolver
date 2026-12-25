/** Absolute buckets: keep the scale comparable across nodes and seats. */
export const reachBands = [
  {
    label: "0%",
    min: 0,
    day: "#f7f8fa",
    night: "#141d2a",
    dayLightInk: false,
    nightLightInk: true,
  },
  {
    label: "<1%",
    min: 0,
    day: "#e2eefb",
    night: "#203653",
    dayLightInk: false,
    nightLightInk: true,
  },
  {
    label: "1–5%",
    min: 0.01,
    day: "#bed9f1",
    night: "#294c75",
    dayLightInk: false,
    nightLightInk: true,
  },
  {
    label: "5–15%",
    min: 0.05,
    day: "#8dbce7",
    night: "#33659a",
    dayLightInk: false,
    nightLightInk: true,
  },
  {
    label: "15–30%",
    min: 0.15,
    day: "#589bd7",
    night: "#508ac1",
    dayLightInk: false,
    nightLightInk: false,
  },
  {
    label: "30–50%",
    min: 0.3,
    day: "#2e70ae",
    night: "#75a9e0",
    dayLightInk: true,
    nightLightInk: false,
  },
  {
    label: "50–75%",
    min: 0.5,
    day: "#19538c",
    night: "#a7cef5",
    dayLightInk: true,
    nightLightInk: false,
  },
  {
    label: "75–100%",
    min: 0.75,
    day: "#112e55",
    night: "#d6eaff",
    dayLightInk: true,
    nightLightInk: false,
  },
] as const;

export function reachBandIndex(value: number | null) {
  if (value === null || !Number.isFinite(value) || value < 0 || value > 1)
    return -1;
  if (value === 0) return 0;
  for (let i = reachBands.length - 1; i > 1; i--)
    if (value >= reachBands[i].min) return i;
  return 1;
}

export const reachInk = { light: "#f7fbff", dark: "#0b1928" } as const;
export function reachBandVariables(
  band: number,
): Record<`--${string}`, string> | undefined {
  const entry = reachBands[band];
  return (
    entry && {
      "--reach-day": entry.day,
      "--reach-night": entry.night,
      "--reach-day-ink": reachInk[entry.dayLightInk ? "light" : "dark"],
      "--reach-night-ink": reachInk[entry.nightLightInk ? "light" : "dark"],
    }
  );
}


// Color domain only; never transform range weights, node reach or labels.
export type ProbabilityHeatScale="local"|"absolute";
const isProbability=(n:unknown):n is number=>typeof n==="number"&&Number.isFinite(n)&&n>=0&&n<=1;
export function probabilityHeatMax(values:readonly (number|null|undefined)[],scale:ProbabilityHeatScale){
  if(scale==="absolute")return 1;
  return values.reduce<number>((max,n)=>isProbability(n)&&n>max?n:max,0);
}
export function probabilityHeatIntensity(value:number|null|undefined,maximum:number){
  if(!isProbability(value))return null;
  if(value===0)return 0;
  if(!Number.isFinite(maximum)||maximum<=0||maximum>1||value>maximum)return null;
  // Square root boosts visibility of smaller valid cells, monotonic.
  return Math.sqrt(value/maximum);
}
