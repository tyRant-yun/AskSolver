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
  setAppearance: (next: ProductAppearance) => void;
}>({ coral: false, setAppearance: () => undefined });

function loadAppearance(): ProductAppearance {
  try {
    return window.localStorage.getItem(key) === "original" ? "original" : "coral";
  } catch {
    return "coral";
  }
}

export function ProductAppearanceProvider({ children }: PropsWithChildren) {
  const [appearance, setAppearance] = useState(loadAppearance);
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (appearance === "coral") root.dataset.productAppearance = "coral";
    else delete root.dataset.productAppearance;
    try {
      window.localStorage.setItem(key, appearance);
    } catch {
      // The selection remains usable when storage is unavailable.
    }
  }, [appearance]);
  const value = useMemo(
    () => ({ coral: appearance === "coral", setAppearance }),
    [appearance],
  );
  return (
    <AppearanceContext.Provider value={value}>
      {children}
    </AppearanceContext.Provider>
  );
}

export const useProductAppearance = () => useContext(AppearanceContext);

export function ProductAppearanceToggle() {
  const { coral, setAppearance } = useProductAppearance();
  return (
    <button
      type="button"
      className="product-appearance-toggle"
      aria-label="暖白珊瑚主题"
      aria-pressed={coral}
      onClick={() => setAppearance(coral ? "original" : "coral")}
    >
      <span className="product-appearance-swatch" aria-hidden="true" />
      <span>暖白珊瑚</span>
    </button>
  );
}
