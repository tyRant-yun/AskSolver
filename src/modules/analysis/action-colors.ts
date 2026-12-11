function wagerSize(value: string) {
  const match = /^(?:Bet|Raise|AllIn|All-in)\((\d+(?:\.\d+)?)\)$/i.exec(value);
  return match
    ? Number(match[1])
    : /^(?:bet|raise|all-?in)$/i.test(value)
      ? Infinity
      : null;
}

const passive = {
  check: { rank: 1, color: "#267f69" },
  limp: { rank: 1, color: "#267f69" },
  call: { rank: 2, color: "#267f69" },
  fold: { rank: 3, color: "#286fad" },
} as const;
const passiveStyle = (action: string) =>
  passive[action.toLowerCase() as keyof typeof passive];

/** Presentation only. Retain original indices for strategy vectors and tree navigation. */
export function actionDisplayOrder(actions: readonly string[]) {
  return actions
    .map((action, index) => {
      const size = wagerSize(action);
      return {
        action,
        index,
        size,
        rank: size === null ? (passiveStyle(action)?.rank ?? 4) : 0,
      };
    })
    .sort(
      (a, b) =>
        a.rank - b.rank || (a.size ?? 0) - (b.size ?? 0) || a.index - b.index,
    );
}

/** One node-wide scale: wager size increases from pale to dark orange. */
export function actionColor(action: string, actions: readonly string[]) {
  const style = passiveStyle(action);
  if (style) return style.color;
  const value = wagerSize(action);
  if (value === null) return "#718195";
  const sizes = [
    ...new Set(
      [...actions, action]
        .map(wagerSize)
        .filter((v): v is number => v !== null),
    ),
  ].sort((a, b) => a - b);
  const t = sizes.length > 1 ? sizes.indexOf(value) / (sizes.length - 1) : 0.5;
  const light = [248, 217, 181],
    dark = [135, 49, 9];
  return `rgb(${light.map((v, i) => Math.round(v + (dark[i] - v) * t)).join(", ")})`;
}

/** A color request for the renderer. The numerical fallback preserves unthemed consumers. */
export function actionPaint(action: string, actions: readonly string[]) {
  const key = action.toLowerCase();
  const fallback = actionColor(action, actions);
  if (key === "limp" || key === "check")
    return `var(--hu-action-check, ${fallback})`;
  if (key === "call" || key === "fold")
    return `var(--hu-action-${key}, ${fallback})`;
  if (/^all-?in(?:\(|$)/i.test(action))
    return `var(--hu-action-allin, ${fallback})`;
  const value = wagerSize(action);
  if (value === null) return `var(--hu-action-unknown, ${fallback})`;
  const sizes = [
    ...new Set(
      [...actions, action]
        .filter((a) => !/^all-?in(?:\(|$)/i.test(a))
        .map(wagerSize)
        .filter((v): v is number => v !== null),
    ),
  ].sort((a, b) => a - b);
  const small =
    sizes.length > 1
      ? 100 * (1 - sizes.indexOf(value) / (sizes.length - 1))
      : 50;
  const from = `var(--hu-action-wager-small, ${fallback})`;
  const to = `var(--hu-action-wager-large, ${fallback})`;
  return small === 100
    ? from
    : small === 0
      ? to
      : `color-mix(in oklch, ${from} ${small.toFixed(3)}%, ${to})`;
}
