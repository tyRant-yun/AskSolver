/** Training-state storage, not compute arithmetic, export encoding or EV accuracy. */
export type ResidentPrecision = {
  mode: "turn-river-e6m9" | "fp32" | "legacy-river-fp16";
  stateBytes?: number;
};
