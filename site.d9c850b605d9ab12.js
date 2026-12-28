import { fmt, pct, ribbon, handText, handHtml } from "./strategy.82b60df5d0040bbf.js";
const $ = (selector) => document.querySelector(selector);
const menu = $("#menu");
function menuOpen(open) {
  menu.setAttribute("aria-expanded", String(open));
  $("#nav").classList.toggle("open", open);
}
menu.addEventListener("click", () =>
  menuOpen(menu.getAttribute("aria-expanded") !== "true"),
);
document.addEventListener("click", (e) => {
  if (!menu.contains(e.target)) menuOpen(false);
});
document.addEventListener("focusin", (e) => {
  if (!e.target.closest(".as-header")) menuOpen(false);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && menu.getAttribute("aria-expanded") === "true") {
    menuOpen(false);
    menu.focus();
  }
});
$("#language").addEventListener("click", (e) => {
  e.currentTarget.hash = document.getElementById(location.hash.slice(1))
    ? location.hash
    : "";
});
for (const button of document.querySelectorAll("[data-hand]")) {
  button.addEventListener("click", () => {
    const { hand, mix, gap } = button.dataset,
      values = mix.split(",").map(Number);
    const order = [1, 2, 0],
      palette = ["check", "bet-to:660", "bet-to:1500"];
    document
      .querySelectorAll("[data-hand]")
      .forEach((b) => b.setAttribute("aria-pressed", String(b === button)));
    const pocket = $("#pocket");
    const faces = hand
      .match(/../g)
      .map((c) => pocket.querySelector("." + c[1]));
    pocket.append(...faces);
    pocket.setAttribute("aria-label", handText(hand));
    $("#pocket-row").innerHTML =
      `<strong>${handHtml(hand)}</strong>${order.map((i) => `<span>${pct(values[i])}</span>`).join("")}${ribbon(palette, order, values)}`;
    $("#hero-gap").textContent = fmt(Number(gap), 5) + " bb";
    $("#open-hand").href = "sandbox/?case=astra&combo=" + hand;
  });
}

const film = $("#film-player"),
  poster = $("#play-film"),
  issue = $("#play-issue");
let cue = 0;
const seek = () => {
  film.currentTime = cue;
};
film.addEventListener("loadedmetadata", seek);
film.addEventListener("error", () => {
  issue.hidden = false;
});
film.addEventListener("timeupdate", () => {
  const items = [...document.querySelectorAll("[data-time]")];
  const now = items
    .filter((b) => Number(b.dataset.time) <= film.currentTime)
    .at(-1);
  for (const b of items)
    if (b === now) b.setAttribute("aria-current", "true");
    else b.removeAttribute("aria-current");
});
function start(seconds) {
  cue = seconds;
  poster.hidden = true;
  film.hidden = false;
  issue.hidden = true;
  if (!film.hasAttribute("src") || film.error) film.src = poster.href;
  else if (film.readyState >= 1) seek();
  film.play().catch((e) => {
    if (e.name !== "AbortError") issue.hidden = false;
  });
}
poster.addEventListener("click", (e) => {
  e.preventDefault();
  start(0);
  film.focus({ preventScroll: true });
});
for (const b of document.querySelectorAll("[data-time]"))
  b.addEventListener("click", () => start(Number(b.dataset.time)));
$("[data-watch]").addEventListener("click", (e) => {
  if (!e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) start(0);
});
window.addEventListener("pagehide", () => film.pause());
