// Shared by the static homepage, the public reader and the offline checks.
// No solver, workspace, session, AI profile or file access lives in this module.
export const suits = { s: "♠", h: "♥", d: "♦", c: "♣" };
export const fmt = (x, n = 2) => (Number.isFinite(x) ? x.toFixed(n) : "—");
export function pct(x, n = 1) {
  if (!Number.isFinite(x)) return "—";
  const s = (100 * x).toFixed(n);
  if (x > 0 && Number(s) === 0) return "<" + (10 ** -n).toFixed(n) + "%";
  if (x < 1 && Number(s) === 100)
    return ">" + (100 - 10 ** -n).toFixed(n) + "%";
  return s + "%";
}
export const money = (x) =>
  Number.isFinite(x) ? Number(x.toFixed(2)) + " bb" : "—";
export const handText = (code) =>
  code
    .match(/../g)
    .map((c) => c[0] + suits[c[1]])
    .join(" ");
export const handHtml = (code) =>
  code
    .match(/../g)
    .map((c) => `<span class="suit ${c[1]}">${c[0]}${suits[c[1]]}</span>`)
    .join("");
export const cardHtml = (code) =>
  `<span class="card-face ${code[1]}">${code[0]}<i>${suits[code[1]]}</i></span>`;
export const canonical = (code) => {
  if (typeof code !== "string" || !/^([2-9TJQKA][shdc]){2}$/i.test(code))
    return null;
  const rank = "AKQJT98765432",
    order = "shdc";
  const cards = code
    .match(/../g)
    .map((c) => c[0].toUpperCase() + c[1].toLowerCase());
  if (cards[0] === cards[1]) return null;
  return cards
    .sort(
      (a, b) =>
        rank.indexOf(a[0]) - rank.indexOf(b[0]) ||
        order.indexOf(a[1]) - order.indexOf(b[1]),
    )
    .join("");
};
export function slotStatus(combo, board, row) {
  if (board.some((c) => combo.includes(c))) return "blocked";
  if (!row) return "outside";
  if (row[1] === 0) return "zero";
  if (row[2] === 0) return "incompatible";
  return "live";
}
export function summarize(rows, actionCount) {
  const m = rows.reduce((n, r) => n + r[2], 0);
  if (!m) return null;
  function avg(fn) {
    let s = 0;
    for (const r of rows) {
      if (!r[2]) continue;
      const x = fn(r);
      if (!Number.isFinite(x)) return null;
      s += r[2] * x;
    }
    return s / m;
  }
  return {
    joint: m,
    eq: avg((r) => r[3]),
    ev: avg((r) => r[4]),
    frequencies: Array.from({ length: actionCount }, (_, i) =>
      avg((r) => r[5]?.[i]),
    ),
    actionEv: Array.from({ length: actionCount }, (_, i) =>
      avg((r) => r[6]?.[i]),
    ),
  };
}
export const palette = (actions, i) => {
  const a = actions[i];
  if (a === "fold") return "fold";
  if (a === "call" || a === "check") return "pass";
  if (a.startsWith("raise-")) return "raise";
  return actions.filter((v) => v.startsWith("bet-")).length > 1 &&
    i === actions.findIndex((v) => v.startsWith("bet-"))
    ? "small"
    : "big";
};
export const ribbon = (actions, order, values) =>
  !values?.every(Number.isFinite)
    ? ""
    : `<span class="ribbon" aria-hidden="true">${order.map((i) => `<i class="paint-${palette(actions, i)}" style="width:${100 * values[i]}%"></i>`).join("")}</span>`;
export function label(a, t) {
  if (a === "check") return t("过牌", "Check");
  if (a === "fold") return t("弃牌", "Fold");
  if (a === "call") return t("跟注", "Call");
  const [type, amount] = a.split(":");
  return (
    (type === "raise-to" ? t("加到 ", "Raise to ") : t("下注 ", "Bet ")) +
    money(Number(amount) / 100)
  );
}
