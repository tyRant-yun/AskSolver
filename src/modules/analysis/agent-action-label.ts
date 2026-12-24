import { lockAction } from "./archive-display";
import { getProductLocale } from "../../i18n/product-locale";
import type { ProductLocale } from "../../i18n/catalog";
const localizedAction: (action: string, locale?: ProductLocale) => string =
  lockAction;
export function agentActionLabel(action: string) {
  return localizedAction(action, getProductLocale());
}
