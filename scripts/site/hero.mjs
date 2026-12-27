import { sample, catalog } from "./check-samples.mjs";
import { handText, handHtml, pct, fmt, ribbon } from "../../site/strategy.js";
import { edition } from "./shell.mjs";

const f = sample("bb77-root.json", catalog.cases.bb77.paths.root.sha256);
const sevens = catalog.hands["77"].map((c) =>
  f.original.rows[0].find((x) => x[0] === c),
);
const suitPaths = {
  s: "M12 1C10 5 2 8.5 2 14a5 5 0 0 0 9.1 3.1c0 2.1-1 4.2-3.4 5.6h8.6c-2.4-1.4-3.4-3.5-3.4-5.6A5 5 0 0 0 22 14C22 8.5 14 5 12 1",
  h: "M12 22C10 18 1 14 1 7.7 1 1 9-.5 12 5.3 15-.5 23 1 23 7.7 23 14 14 18 12 22",
  d: "M12 0 21 12 12 24 3 12Z",
  c: "M9.2 10A5.3 5.3 0 1 1 14.8 10a5.3 5.3 0 1 1-1.7 6.1c0 2 1 4.7 3.7 6.6H7.2c2.7-1.9 3.7-4.6 3.7-6.6a5.3 5.3 0 1 1-1.7-6.1",
};
const pips = {
  4: [
    [34, 29],
    [66, 29],
    [34, 111],
    [66, 111],
  ],
  7: [
    [34, 29],
    [66, 29],
    [50, 49],
    [34, 70],
    [66, 70],
    [34, 111],
    [66, 111],
  ],
  8: [
    [34, 29],
    [66, 29],
    [50, 49],
    [34, 70],
    [66, 70],
    [50, 91],
    [34, 111],
    [66, 111],
  ],
};
// Small self-contained vector playing cards, legible before any JS loads.
function face(code) {
  const [rank, suit] = code;
  const index = `<text x="12" y="23" text-anchor="middle" fill="currentColor" font-family="Georgia,serif" font-size="21" font-weight="bold">${rank}</text><use href="#pip-${suit}" x="5" y="26" width="14" height="14"/>`;
  const foil = `<path d="M23 17H77V123H23Z" fill="#f7e8c7" stroke="currentColor"/><path d="M27 21H73V119H27Z" stroke="#bf8d43" fill="none"/>
 <g id="royal"><path d="M29 29 39 38 45 25 53 37 67 26 63 44 35 45Z" fill="#dba83b" stroke="currentColor" stroke-width="2"/>
 <path d="M31 39 61 42 67 52 60 65 70 70 31 75 35 53Z" fill="currentColor"/>
 <path d="M44 45 60 44 66 54 62 55 60 61 51 63 44 57Z" fill="ivory"/>
 <path d="M53 50 59 49 57 52Z" fill="currentColor"/><path d="M57 58H62" stroke="#c83a2d" stroke-width="2"/>
 <path d="M26 64 44 58 62 77 27 75Z" fill="#ba3927" stroke="currentColor"/><path d="M31 64 43 61 55 73" fill="none" stroke="ivory" stroke-width="2"/>
 <circle cx="40" cy="53" r="4" fill="#e3ab3d"/></g><use href="#royal" transform="rotate(180 50 70)"/>
 <path d="m26 64 48 12" stroke="currentColor" stroke-width="7"/><path d="m26 64 48 12" stroke="#ecc26a" stroke-width="3"/>`;
  const middle =
    rank === "Q"
      ? foil
      : pips[rank]
          .map(
            ([x, y]) =>
              `<use href="#pip-${suit}" width="20" height="20" x="${x - 10}" y="${y - 10}" transform="rotate(${y > 70 ? 180 : 0} ${x} ${y})"/>`,
          )
          .join("");
  return `<svg viewBox="0 0 100 140" class="playing ${suit}" aria-hidden="true"><rect x="1" y="1" width="98" height="138" rx="7" fill="#fffdf6" stroke="#ddd9cf" stroke-width="1.3"/>${index}<g transform="rotate(180 50 70)">${index}</g>${middle}</svg>`;
}
export function liveExample(t) {
  const [combo, , , , , strategy, actionEv] = sevens[0],
    ranges = f.original.frequencies;
  const bar = (values) => ribbon(f.actions, f.order, values);
  const legend = [t("过牌", "Check"), "5.63 bb", "16.88 bb"];
  return `<figure class="felt" aria-labelledby="felt-title">
 <svg class="suitdefs" width="0" height="0" aria-hidden="true"><defs>${Object.entries(
   suitPaths,
 )
   .map(
     ([s, path]) =>
       `<symbol id="pip-${s}" viewBox="0 0 24 24"><path fill="currentColor" d="${path}"/></symbol>`,
   )
   .join("")}</defs></svg>
 <figcaption id="felt-title"><span>${edition(t)} · ${t("已解示例", "Solved example")}</span><span>BB <i>vs</i> BTN　·　22.5 bb</span></figcaption>
 <div class="deal">
 <div><div class="community" role="img" aria-label="${handText(f.board.join(""))}">${f.board.map(face).join("")}</div><small>${t("翻牌", "FLOP")}</small></div>
 <span class="felt-ring" aria-hidden="true"></span>
 <div><div id="pocket" class="pocket" role="img" aria-label="${handText(combo)}">${[...Object.keys(suitPaths).filter(s=>!combo.includes(s)),...combo.match(/../g).map(c=>c[1])].map((s) => face("7" + s)).join("")}</div><small>${t("你的手牌", "YOUR HAND")} · BB</small></div>
 </div>
 <div class="mix-reading" aria-live="polite">
 <div class="mix-axis"><span></span>${f.order.map((i) => `<span><i class="dot paint-${["pass", "small", "big"][i]}"></i>${legend[i]}</span>`).join("")}</div>
 <div class="mix-row"><strong>${t("BB 全范围", "BB range")}</strong>${f.order.map((i) => `<span>${pct(ranges[i])}</span>`).join("")}${bar(ranges)}</div>
 <div class="mix-row" id="pocket-row"><strong>${handHtml(combo)}</strong>${f.order.map((i) => `<span>${pct(strategy[i])}</span>`).join("")}${bar(strategy)}</div>
 </div>
 <div class="mini-choices" role="group" aria-label="${t("切换 77 组合", "Switch sevens")}">
 ${sevens.map(([c, , , , , s, e], i) => `<button type="button" data-hand="${c}" data-mix="${s.join()}" data-gap="${Math.abs(e[1] - e[2])}" aria-label="${handText(c)}" aria-pressed="${i === 0}">${handHtml(c)}</button>`).join("")}
 </div>
 <footer><span>${t("两注 EV 差", "Bet EV gap")} <b id="hero-gap">${fmt(Math.abs(actionEv[1] - actionEv[2]), 5)} bb</b></span><a id="open-hand" href="sandbox/?case=bb77&amp;combo=${combo}">${t("进入这手牌", "Open this hand")} →</a></footer></figure>`;
}
