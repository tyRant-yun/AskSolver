import { formatStudyText, studyText } from "../../i18n/study-copy";
import { useProductLocale } from "../../i18n/product-locale";
import { trial } from "./compact-api";
import { TrialLibrary } from "./StudyFiles";
import { useState } from "react";
import { useProductAppearance } from "../../app/product-appearance";
import s from "./RealAnalysisPage.module.css";
import { OfflineTurnWorkbenchSource } from "./OfflineTurnWorkbenchSource";
import {
  OfflineTurnStudyList,
  useOfflineTurnCatalog,
} from "./OfflineTurnStudyList";
import { StudyDrawer } from "./StudyDrawer";
import { useStudyPreference } from "./use-study-preference";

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
  const { locale } = useProductLocale();
  const { coral, night } = useProductAppearance();
  const [theme, change] = useStudyPreference(
    "riverline.hu.theme.v1",
    ["day", "matte"],
    "day",
  );
  const [skin] = useStudyPreference(
    "riverline.hu.skin.v1",
    ["glass", "silver", "felt"],
    "glass",
  );
  return (
    <main
      aria-label={formatStudyText(locale, "localOfflineStudyLibrary")}
      className={
        s.page +
        " riverline-study riverline-hu-product hu-compact-mode rl-study-reader"
      }
      data-hu-skin={coral ? "coral" : skin}
      data-hu-visual={coral ? (night ? "matte" : "day") : theme}
      data-four-color
    >
      <ArchiveReader
        key={workspaceKey}
        {...props}
        navigation={
          props.navigation ?? (
            <div className="hu-nav-controls">
              {!coral && (
                <button
                  type="button"
                  onClick={() => change(theme === "day" ? "matte" : "day")}
                >
                  {theme === "day" ? studyText("switchToDarkTheme") : studyText("switchToLightTheme")}
                </button>
              )}
            </div>
          )
        }
      />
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
