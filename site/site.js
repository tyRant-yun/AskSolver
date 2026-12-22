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
const links = all("nav a");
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

// Focus stays on the chosen action. Buttons also support standard arrow navigation.
function controls(selector, change) {
  const buttons = all(selector + " button");
  buttons.forEach((button, i) => {
    button.onclick = () => {
      buttons.forEach((x) =>
        x.setAttribute("aria-pressed", String(x === button)),
      );
      change(button);
    };
    button.onkeydown = (e) => {
      const next = {
        ArrowLeft: i - 1,
        ArrowRight: i + 1,
        Home: 0,
        End: buttons.length - 1,
      }[e.key];
      if (next === undefined) return;
      e.preventDefault();
      const target = buttons[(next + buttons.length) % buttons.length];
      target.focus({ preventScroll: true });
      target.click();
    };
  });
  buttons[0].click();
}
const animate = (el) => {
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
    el.animate([{ opacity: 0.55 }, { opacity: 1 }], {
      duration: 175,
      easing: "ease-out",
    });
};
const response = q("#response");
controls(".choices", (button) => {
  const { call, fold, img } = button.dataset;
  q("#call").textContent = call + "%";
  q("#fold").textContent = fold + "%";
  response.alt =
    button.innerText.replace(/\s+/g, " ") +
    " · IP " +
    (english ? "calls " : "跟注 ") +
    call +
    "%";
  if (response.getAttribute("src") !== img) {
    response.src = img;
    response.closest("button").dataset.zoom = img;
    animate(response);
  }
});
controls(".switches", (button) => {
  for (const panel of all(".analysis-view")) {
    panel.hidden = panel.id !== button.getAttribute("aria-controls");
    if (!panel.hidden) animate(panel);
  }
});
q("#spec-trigger").onclick = () => {
  q("#settings").open = true;
};
if (location.hash === "#settings") q("#settings").open = true;

// Keep the MP4 out of the initial load. The browser supplies captions, seeking and fullscreen.
const video = q("video"),
  chapters = all(".chapters button");
video.controls = false;
function cue(e) {
  video.controls = true;
  e.preventDefault();
  if (e.currentTarget.matches("a")) q("#demo").scrollIntoView();
  q(".cover").hidden = true;
  const seek = Number(e.currentTarget.dataset.time);
  if (video.readyState >= 1) video.currentTime = seek;
  else
    video.addEventListener(
      "loadedmetadata",
      () => {
        video.currentTime = seek;
      },
      { once: true },
    );
  video.play().catch(() => {
    video.controls = true;
  });
  if (e.currentTarget.matches(".cover,a")) video.focus({ preventScroll: true });
}
for (const b of all("[data-time]")) b.onclick = cue;
video.onplay = () => {
  q(".cover").hidden = true;
};
video.ontimeupdate = () => {
  const active = chapters
    .filter((b) => video.currentTime >= Number(b.dataset.time))
    .at(-1);
  for (const b of chapters) {
    b.classList.toggle("playing", b === active);
    if (b === active) b.setAttribute("aria-current", "true");
    else b.removeAttribute("aria-current");
  }
};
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
