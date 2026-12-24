import { parseLocale, translate, type ProductLocale, type MessageKey } from "./catalog";
import { useSyncExternalStore } from "react";
const key = "asksolver.ui.locale.v1";
const listeners = new Set<() => void>();
function read(): ProductLocale {
  try { return parseLocale(window.localStorage.getItem(key)); } catch { return "zh-CN"; }
}
let locale = read();
export const getProductLocale = (): ProductLocale => locale;
function apply(next: ProductLocale) {
  locale = next;
  if (typeof document !== "undefined") {
    document.documentElement.lang = next;
    document.title = translate(next, "title");
    document.querySelector('meta[name="description"]')?.setAttribute("content", translate(next, "desc"));
  }
  listeners.forEach(fn => fn());
}
if (typeof window !== "undefined") {
  apply(locale);
  window.addEventListener("storage", event => {
    if (event.storageArea === window.localStorage && (event.key === key || event.key === null)) apply(read());
  });
}
export function setProductLocale(next: ProductLocale) {
  try { localStorage.setItem(key, next); } catch { /* Still switch for the current session. */ }
  apply(next);
}
const subscribe = (notify: () => void) => { listeners.add(notify); return () => { listeners.delete(notify); }; };
export function useProductLocale() {
  const locale = useSyncExternalStore(subscribe, getProductLocale, () => "zh-CN" as const);
  return { locale, t: (key: MessageKey) => translate(locale, key) };
}
