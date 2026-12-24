import { useState } from "react";
import { setProductLocale, useProductLocale } from "./product-locale";

export function LanguageSelect() {
  const { locale, t } = useProductLocale();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <>
      <select
        className="product-language-select"
        aria-label={t("lang")}
        title={t("langHint")}
        disabled={saving}
        value={locale}
        onChange={async (event) => {
          const next = event.currentTarget.value === "en" ? "en" : "zh-CN";
          setFailed(false);
          setSaving(true);
          try {
            await setProductLocale(next);
          } catch {
            setFailed(true);
          } finally {
            setSaving(false);
          }
        }}
      >
        <option value="zh-CN" lang="zh-CN">
          中文
        </option>
        <option value="en" lang="en">
          English (Preview)
        </option>
      </select>
      {failed && (
        <span role="alert">
          {locale === "en"
            ? "Language was not saved. Try again."
            : "语言未保存，请重试。"}
        </span>
      )}
    </>
  );
}
