import { useProductLocale } from "../i18n/product-locale";
import { LanguageSelect } from "../i18n/LanguageSelect";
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
import { ProductAppearanceMenu } from "./product-appearance";
import { NoticeCenter } from "./NoticeCenter";
import { CommunityLinks, FirstLaunchWelcome } from "./Community";
import { ComputeJobEntry, ComputeJobsProvider } from "./ComputeJobs";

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

  // Older desktop builds and ordinary browsers retain the standard external anchor.
  // In native hosts the trusted click sends only an allowlisted locale intent.
  function openOfficialSite(event: MouseEvent<HTMLAnchorElement>) {
    const native = window as unknown as {
      asksolverOfficialSiteBridge?: boolean;
      chrome?: { webview?: { postMessage(message: string): void } };
    };
    if (!native.asksolverOfficialSiteBridge || !native.chrome?.webview || !event.nativeEvent.isTrusted) return;
    try {
      native.chrome.webview.postMessage("asksolver-official-site:" + locale);
      event.preventDefault();
    } catch {
      // Let the regular anchor use the host's exact official-site popup allowlist.
    }
  }

  return (
    <ComputeJobsProvider><div className="product-shell">
      <header className="product-header">
        <a
          href={locale === "en" ? "https://tyrant-yun.github.io/AskSolver/en/" : "https://tyrant-yun.github.io/AskSolver/"}
          target="_blank"
          rel="noopener noreferrer"
          onClick={openOfficialSite}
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
                <svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinejoin="round">
                  {workspace === "study" ? (
                    <path d="M3 3h14v14H3zM3 8h14M8 3v14m4.5-7v5m-2-2h4" />
                  ) : (
                    <path d="M6 7h9v11H6zM4 14 1.8 4.5l8.8-2.1.6 2.4m-.7 5.3 1.8 2.4-1.8 2.4-1.8-2.4z" />
                  )}
                </svg>
                {t(workspace)}
              </Link>
            );
          })}
        </nav>
        <div className="product-header-appearance">
          <CommunityLinks locale={locale} />
          <ComputeJobEntry beforeOpen={()=>beforeLeave.current?.()}/>
          <NoticeCenter />
          <LanguageSelect />
          <ProductAppearanceMenu />
        </div>
      </header>
      <FirstLaunchWelcome />
      <ClientUpdateNotice />
      <LeaveContext.Provider value={beforeLeave}>
        <div className="product-workspace" key={current}>
          <Outlet />
        </div>
      </LeaveContext.Provider>
    </div></ComputeJobsProvider>
  );
}
