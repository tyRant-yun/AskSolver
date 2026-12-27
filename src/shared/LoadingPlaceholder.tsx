import { useProductLocale } from "../i18n/product-locale";
import "./loading-placeholder.css";

/** Neutral reserved space for unread content. No simulated values or progress. */
export function LoadingPlaceholder({
  rows = 1,
  label,
}: {
  rows?: number;
  label?: string;
}) {
  const { locale } = useProductLocale();
  return (
    <div
      className="as-loading"
      role="status"
      aria-label={label ?? (locale === "en" ? "Loading" : "读取中")}
    >
      {Array.from({ length: rows }, (_, i) => (
        <span key={i} aria-hidden="true" />
      ))}
    </div>
  );
}
