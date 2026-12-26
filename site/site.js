const q = (selector) => document.querySelector(selector);
const all = (selector) => [...document.querySelectorAll(selector)];
const english = document.documentElement.lang === "en";
document.documentElement.classList.add("ready");

function toggleMenu(open) {
  q(".bar").classList.toggle("open", open);
  q("#menu").setAttribute("aria-expanded", String(open));
}
q("#menu").onclick = () => toggleMenu(!q(".bar").classList.contains("open"));
document.addEventListener("click", (e) => {
  if (!e.target.closest("#menu")) toggleMenu(false);
});
document.addEventListener("focusin", (e) => {
  if (!e.target.closest("header")) toggleMenu(false);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && q(".bar").classList.contains("open")) {
    toggleMenu(false);
    q("#menu").focus();
  }
});
q(".lang").onclick = (e) => {
  const id = location.hash.slice(1);
  if (id && document.getElementById(id)) e.currentTarget.hash = id;
};
const links = all('nav a[href^="#"]');
function trackSection() {
  const pos =
    q("#download").getBoundingClientRect().top < innerHeight * 0.35 &&
    q("#guide").getBoundingClientRect().top >= innerHeight * 0.35
      ? null
      : links
          .filter(
            (a) => q(a.hash).getBoundingClientRect().top < innerHeight * 0.35,
          )
          .at(-1);
  for (const a of links) {
    a.classList.toggle("current", a === pos);
    if (a === pos) a.setAttribute("aria-current", "location");
    else a.removeAttribute("aria-current");
  }
}
trackSection();
window.addEventListener("scroll", trackSection, { passive: true });

// Open the user-controlled source image viewer.
const viewer = q("#viewer"),
  box = q(".viewport"),
  full = box.querySelector("img");
function scale(x = 0.5, y = 0.5) {
  const large = viewer.classList.toggle("large");
  q("#scale").setAttribute("aria-pressed", String(large));
  box.scrollLeft = x * full.clientWidth - box.clientWidth / 2;
  box.scrollTop = y * full.clientHeight - box.clientHeight / 2;
}
for (const trigger of all("button[data-zoom]")) {
  trigger.onclick = () => {
    full.src = trigger.dataset.zoom;
    full.alt = trigger.querySelector("img")?.alt || trigger.innerText;
    viewer.showModal();
    q("#close").focus();
  };
}
q("#scale").onclick = () => scale();
full.onclick = (e) =>
  scale(e.offsetX / full.clientWidth, e.offsetY / full.clientHeight);
q("#close").onclick = () => viewer.close();
viewer.onclick = (e) => {
  if (e.target === viewer) viewer.close();
};
viewer.onclose = () => {
  viewer.classList.remove("large");
  q("#scale").setAttribute("aria-pressed", "false");
  full.removeAttribute("src");
};
