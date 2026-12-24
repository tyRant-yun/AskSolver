import { useProductLocale } from "../i18n/product-locale";
import {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from "react";

type ProductAppearance = "original" | "coral";
const key = "riverline.product.appearance.v1";
const AppearanceContext = createContext<{
  coral: boolean;
  night: boolean;
  toggleNight: () => void;
  setAppearance: (next: ProductAppearance) => void;
}>({
  coral: false,
  night: false,
  toggleNight: () => undefined,
  setAppearance: () => undefined,
});

function loadAppearance(): ProductAppearance {
  try {
    return window.localStorage.getItem(key) === "original"
      ? "original"
      : "coral";
  } catch {
    return "coral";
  }
}

export function ProductAppearanceProvider({ children }: PropsWithChildren) {
  const [appearance, setAppearance] = useState(loadAppearance);
  const [night, setNight] = useState(() => {
    try {
      return localStorage.getItem("riverline.coral.night") === "true";
    } catch {
      return false;
    }
  });
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (appearance === "coral")
      root.dataset.productAppearance = night ? "graphite" : "coral";
    else delete root.dataset.productAppearance;
    try {
      window.localStorage.setItem(key, appearance);
      window.localStorage.setItem("riverline.coral.night", String(night));
    } catch {
      // The selection remains usable when storage is unavailable.
    }
  }, [appearance, night]);
  const value = useMemo(
    () => ({
      coral: appearance === "coral",
      night,
      toggleNight: () => setNight((value) => !value),
      setAppearance,
    }),
    [appearance, night],
  );
  return (
    <AppearanceContext.Provider value={value}>
      {children}
    </AppearanceContext.Provider>
  );
}

export const useProductAppearance = () => useContext(AppearanceContext);

export function ProductAppearanceToggle() {
  const { locale } = useProductLocale();
  const { coral, night, toggleNight, setAppearance } = useProductAppearance();
  const switchLabel = locale === "en" ? (night ? "Use light theme" : "Use dark theme") : night ? "切换到日间" : "切换到夜间";
  return (
    <>
      {coral && (
        <button
          type="button"
          className="rl-tone"
          aria-label={switchLabel}
          title={switchLabel}
          onClick={toggleNight}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            width="17"
            height="17"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
          >
            {night ? (
              <>
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" />
              </>
            ) : (
              <path d="M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14Z" />
            )}
          </svg>
        </button>
      )}
      <button
        type="button"
        className="product-appearance-toggle"
        aria-label={locale === "en" ? "Warm coral theme" : "暖白珊瑚主题"}
        aria-pressed={coral}
        onClick={() => setAppearance(coral ? "original" : "coral")}
      >
        <span className="product-appearance-swatch" aria-hidden="true" />
        <span>{locale === "en" ? (coral && night ? "Graphite" : "Coral") : (coral && night ? "暖石墨" : "暖白珊瑚")}</span>
      </button>
    </>
  );
}
