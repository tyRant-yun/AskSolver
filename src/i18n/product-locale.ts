import { translate, type ProductLocale, type MessageKey } from "./catalog";
import {
  isProductLocale,
  languageDefault,
} from "../../contracts/product-locale";
import { useSyncExternalStore } from "react";

const key = "asksolver.ui.locale.v1";
const listeners = new Set<() => void>();
const bootstrap =
  typeof document === "undefined"
    ? undefined
    : document.documentElement.dataset;
const cap = bootstrap?.localeCap;
function oldChoice(): ProductLocale | null {
  try {
    const value = window.localStorage.getItem(key);
    return isProductLocale(value) ? value : null;
  } catch {
    return null;
  }
}
function systemDefault(): ProductLocale {
  const host = bootstrap?.localeSystem;
  return isProductLocale(host)
    ? host
    : languageDefault(
        typeof navigator === "undefined" ? undefined : navigator.language,
      );
}
const stable = bootstrap?.localeChoice;
const legacy = oldChoice();
let locale = isProductLocale(stable) ? stable : (legacy ?? systemDefault());
let revision = 0;
export const getProductLocale = (): ProductLocale => locale;
function apply(next: ProductLocale) {
  locale = next;
  if (typeof document !== "undefined") {
    document.documentElement.lang = next;
    document.title = translate(next, "title");
    document
      .querySelector('meta[name="description"]')
      ?.setAttribute("content", translate(next, "desc"));
  }
  listeners.forEach((fn) => fn());
}
async function persist(
  choice: ProductLocale,
  mode: "select" | "migrate",
): Promise<ProductLocale> {
  const response = await fetch("/api/product/ui-locale/v1", {
    method: "POST",
    mode: "same-origin",
    cache: "no-store",
    headers: {
      "x-asksolver-locale-cap": cap!,
      "x-asksolver-ui-locale": choice,
      "x-asksolver-locale-mode": mode,
    },
  });
  if (!response.ok) throw new Error("LOCALE_NOT_SAVED");
  const saved = (await response.json()).locale;
  if (!isProductLocale(saved)) throw new Error("LOCALE_NOT_SAVED");
  return saved;
}
if (typeof window !== "undefined") {
  apply(locale);
  // Only the old key in this exact origin is attributable to this installation.
  // Never scrape the WebView profile to guess an explicit choice on another port.
  if (cap && !isProductLocale(stable) && legacy) {
    void persist(legacy, "migrate")
      .then((saved) => {
        if (!revision) apply(saved);
      })
      .catch(() => {});
  }
  if (!cap)
    window.addEventListener("storage", (event) => {
      if (
        event.storageArea === window.localStorage &&
        (event.key === key || event.key === null)
      )
        apply(oldChoice() ?? systemDefault());
    });
}
export async function setProductLocale(next: ProductLocale) {
  ++revision;
  if (cap) {
    // Publish a successful selection only after the durable replacement completes.
    apply(await persist(next, "select"));
    return;
  }
  try {
    localStorage.setItem(key, next);
  } catch {
    /* Browser preview can still switch for this tab. */
  }
  apply(next);
}
const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
  };
};
export function useProductLocale() {
  const locale = useSyncExternalStore(
    subscribe,
    getProductLocale,
    getProductLocale,
  );
  return { locale, t: (key: MessageKey) => translate(locale, key) };
}
