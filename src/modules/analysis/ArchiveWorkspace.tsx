import { useLocation } from "react-router-dom";
import { formatStudyText } from "../../i18n/study-copy";
import { useProductLocale } from "../../i18n/product-locale";
import { trial } from "./compact-api";
import { TrialLibrary } from "./StudyFiles";
import { useState, useRef, useLayoutEffect } from "react";
import "./archive-viewport.css";
import s from "./RealAnalysisPage.module.css";
import { OfflineTurnWorkbenchSource } from "./OfflineTurnWorkbenchSource";
import {
  OfflineTurnStudyList,
  useOfflineTurnCatalog,
} from "./OfflineTurnStudyList";
import { StudyDrawer } from "./StudyDrawer";

function ArchiveList() {
  const catalog = useOfflineTurnCatalog();
  return <OfflineTurnStudyList {...catalog} />;
}

export function ArchiveWorkspace({
  workspaceKey,
  ...props
}: React.ComponentProps<typeof OfflineTurnWorkbenchSource> & {
  workspaceKey: string;
}) {
  const route = useLocation();
  const viewport=useRef<HTMLElement>(null);
  useLayoutEffect(()=>{
    const el=viewport.current;if(!el)return;
    const update=()=>{
      // The app can have a real header above this workspace. Constrain the
      // actual available viewport, not an assumed static header height.
      const top=Math.max(0,Math.round(el.getBoundingClientRect().top+window.scrollY));
      const value=top+"px";
      if(el.style.getPropertyValue("--archive-top")!==value)el.style.setProperty("--archive-top",value);
    };
    update();window.addEventListener("resize",update);
    const observer=new ResizeObserver(update);if(el.parentElement)observer.observe(el.parentElement);
    return ()=>{observer.disconnect();window.removeEventListener("resize",update);};
  },[]);
  const { locale } = useProductLocale();
  return (
    <main
      ref={viewport}
      aria-label={formatStudyText(locale, "localOfflineStudyLibrary")}
      className={
        s.page +
        " riverline-study riverline-hu-product hu-compact-mode rl-study-reader rl-fixed-archive"
      }
      data-four-color
    >
      <ArchiveReader key={route.key + ":" + workspaceKey} {...props} />
    </main>
  );
}

function ArchiveReader(
  props: React.ComponentProps<typeof OfflineTurnWorkbenchSource>,
) {
  const [library, setLibrary] = useState(false);
  const { t } = useProductLocale();
  return (
    <>
      <OfflineTurnWorkbenchSource
        {...props}
        openLibrary={props.presentation ? undefined : () => setLibrary(true)}
      />
      {library && (
        <StudyDrawer
          open
          title={t("localLibrary")}
          onClose={() => setLibrary(false)}
        >
          {trial ? <TrialLibrary /> : <ArchiveList />}
        </StudyDrawer>
      )}
    </>
  );
}
