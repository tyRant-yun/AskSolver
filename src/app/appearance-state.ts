import {
  isDesktopAppearance,
  readDesktopTheme,
  saveDesktopTheme,
  type DesktopTheme,
} from "./desktop-appearance";

export const themes = [
  "coral",
  "porcelain",
  "obsidian",
] as const satisfies readonly DesktopTheme[];
export type Appearance = {
  theme: DesktopTheme;
  status: "ready" | "loading" | "saving" | "temporary" | "backup";
};

const preference = "asksolver.ui.appearance.v2";
const legacy = [
  "riverline.product.appearance.v1",
  "riverline.coral.night",
  "riverline.hu.theme.v1",
  "riverline.hu.skin.v1",
] as const;
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function isTheme(value: string | null): value is DesktopTheme {
  return themes.some((theme) => theme === value);
}

// Never remove a legacy choice unless its replacement was durably accepted.
// The portrait, locale, research drafts and game histories have other owners.
function storeTheme(storage: Store, theme: DesktopTheme) {
  storage.setItem(preference, theme);
  for (const key of legacy) {
    try {
      storage.removeItem(key);
    } catch {
      // The new preference already takes precedence.
    }
  }
}

export function browserAppearance(getStore: () => Store): Appearance {
  let theme: DesktopTheme = "coral";
  try {
    const storage = getStore();
    const current = storage.getItem(preference);
    if (isTheme(current)) return { theme: current, status: "ready" };
    const [brand, night, tone, skin] = legacy.map((key) =>
      storage.getItem(key),
    );
    if (brand === "original")
      theme = tone === "matte" ? "obsidian" : "porcelain";
    else if (
      brand === "graphite" ||
      brand === "original-night" ||
      (brand === "coral" && night === "true") ||
      (brand === null && (night === "true" || tone === "matte"))
    )
      theme = "obsidian";
    if ([brand, night, tone, skin].some((value) => value !== null))
      storeTheme(storage, theme);
    return { theme, status: "ready" };
  } catch {
    return { theme, status: "temporary" };
  }
}

// Discard retired display parameters before the router captures its first entry.
// Keep the raw encoding of all unrelated parameters, the fragment and history state.
export function cleanAppearanceUrl(url: URL) {
  const query = url.search.slice(1).split("&");
  const remaining = query.filter((field) => {
    const key = new URLSearchParams(field).keys().next().value;
    return key !== "huVisual" && key !== "huSkin";
  });
  if (remaining.length !== query.length)
    return (
      url.pathname +
      (remaining.length ? "?" + remaining.join("&") : "") +
      url.hash
    );
}

let value: Appearance = { theme: "coral", status: "loading" };
let revision = 0;
const listeners = new Set<() => void>();
export const appearanceSnapshot = () => value;
export function subscribeAppearance(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function publish(theme: DesktopTheme, status: Appearance["status"]) {
  value = { theme, status };
  const root = document.documentElement;
  delete root.dataset.appearancePending;
  if (root.dataset.productAppearance !== theme) {
    root.dataset.productAppearance = theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta)
      meta.setAttribute(
        "content",
        getComputedStyle(root).getPropertyValue("--workspace-bg").trim(),
      );
  }
  listeners.forEach((listener) => listener());
}

// Called once, outside React's StrictMode replay. Bound the initial wait so that
// a stalled host cannot block access to the workspace or to the picker itself.
export function initializeAppearance() {
  const url = cleanAppearanceUrl(new URL(window.location.href));
  if (url) window.history.replaceState(window.history.state, "", url);
  if (!isDesktopAppearance()) {
    const result = browserAppearance(() => window.localStorage);
    publish(result.theme, result.status);
    return;
  }
  document.documentElement.dataset.appearancePending = "";
  const initial = revision;
  const fallback = window.setTimeout(() => {
    if (revision === initial) publish("coral", "loading");
  }, 250);
  void readDesktopTheme()
    .then(({ mode, theme }) => {
      if (revision !== initial) return;
      if (mode === "offline") publish("coral", "temporary");
      else publish(theme, mode);
    })
    .catch(() => {
      if (revision === initial) publish("coral", "temporary");
    })
    .finally(() => window.clearTimeout(fallback));
}

export function chooseAppearance(theme: DesktopTheme) {
  if (theme === value.theme && value.status === "ready") return;
  const choice = ++revision;
  if (!isDesktopAppearance()) {
    try {
      storeTheme(window.localStorage, theme);
      publish(theme, "ready");
    } catch {
      publish(theme, "temporary");
    }
    return;
  }
  if (value.status === "backup") {
    publish(theme, "backup");
    return;
  }
  publish(theme, "saving");
  // The adapter orders writes. Only the receipt for the last selection matters.
  void saveDesktopTheme(theme).then(
    () => {
      if (revision === choice) publish(theme, "ready");
    },
    () => {
      if (revision === choice) publish(theme, "temporary");
    },
  );
}
