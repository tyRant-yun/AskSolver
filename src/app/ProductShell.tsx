import { useProductLocale } from "../i18n/product-locale";
import { setProductLocale } from "../i18n/product-locale";
import { brandIcon } from "../shared/brand";
import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  type MouseEvent,
} from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { ClientUpdateNotice } from "../modules/play/ClientUpdateNotice";
import { ProductAppearanceToggle } from "./product-appearance";

const destinations = [
  ["study", "/solver/real"],
  ["practice", "/play"],
] as const;
type Workspace = (typeof destinations)[number][0];
type Visit = { url: string; state: unknown };
type BeforeLeave = () => void;
const LeaveContext = createContext<
  React.RefObject<BeforeLeave | undefined> | undefined
>(undefined);

export function useBeforeWorkspaceLeave(beforeLeave: BeforeLeave) {
  const callback = useContext(LeaveContext);
  useLayoutEffect(() => {
    if (!callback) return;
    callback.current = beforeLeave;
    return () => {
      if (callback.current === beforeLeave) callback.current = undefined;
    };
  }, [callback, beforeLeave]);
}

export function ProductShell() {
  const { locale, t } = useProductLocale();
  const { pathname } = useLocation();
  const current = pathname === "/play" ? "practice" : "study";
  const visits = useRef<Partial<Record<Workspace, Visit>>>({});
  const beforeLeave = useRef<BeforeLeave | undefined>(undefined);

  function leave(event: MouseEvent<HTMLAnchorElement>, target: Workspace) {
    if (
      event.button !== 0 ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    )
      return;
    if (target === current) {
      event.preventDefault();
      return;
    }
    beforeLeave.current?.();
    const { pathname, search, hash } = window.location;
    visits.current[current] = {
      url: pathname + search + hash,
      state: window.history.state?.usr,
    };
  }

  return (
    <div className="product-shell">
      <header className="product-header">
        <a
          href={locale === "en" ? "https://tyrant-yun.github.io/AskSolver/en/" : "https://tyrant-yun.github.io/AskSolver/"}
          target="_blank"
          rel="noopener noreferrer"
          className="product-brand"
          aria-label={t("site")}
          title={t("site")}
        >
          <img src={brandIcon} alt="" />
          AskSolver
        </a>
        <nav aria-label={t("mainNav")}>
          {destinations.map(([workspace, href]) => {
            const visit = visits.current[workspace];
            return (
              <Link
                key={workspace}
                to={visit?.url ?? href}
                state={visit?.state}
                onClick={(event) => leave(event, workspace)}
                aria-current={current === workspace ? "page" : undefined}
              >
                {t(workspace)}
              </Link>
            );
          })}
        </nav>
        <div className="product-header-appearance">
          <select className="product-language-select" aria-label={t("lang")} title={t("langHint")}
              value={locale} onChange={e => setProductLocale(e.currentTarget.value === "en" ? "en" : "zh-CN")}>
            <option value="zh-CN" lang="zh-CN">中文</option>
            <option value="en" lang="en">English (Preview)</option>
          </select>
          <ProductAppearanceToggle />
        </div>
      </header>
      <ClientUpdateNotice />
      <LeaveContext.Provider value={beforeLeave}>
        <div className="product-workspace" key={current}>
          <Outlet />
        </div>
      </LeaveContext.Provider>
    </div>
  );
}
