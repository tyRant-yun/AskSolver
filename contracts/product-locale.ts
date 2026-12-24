export const productLocales = ["zh-CN","en"] as const;
export type ProductLocale = typeof productLocales[number];

export function isProductLocale(value: unknown): value is ProductLocale {
  return value === "zh-CN" || value === "en";
}
/** OS display language, not location, keyboard layout, browser origin or account. */
export function languageDefault(language: string | undefined): ProductLocale {
  return typeof language === "string" && /^zh(?:-|$)/i.test(language) ? "zh-CN" : "en";
}

// This hint controls prose only. It is not a tool input or a change to an archive.
export function replyLanguageInstruction(locale: ProductLocale = "zh-CN") {
  const fallback = locale === "en" ? "English" : "Simplified Chinese";
  return "Use the answer language explicitly requested by the user; otherwise match the current question's language. UI default for language-neutral questions (e.g. ‘77?’): " + fallback + ". Do not infer language from history, instructions or tool output. Keep action IDs, card notation, and numerical units unchanged.";
}
