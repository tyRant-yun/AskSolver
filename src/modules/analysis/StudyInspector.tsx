import { studyText } from "../../i18n/study-copy";
import { useEffect, useState, type ReactNode } from "react";
export function StudyInspector({
  children,
  filters,
  selection,
}: {
  children: ReactNode;
  filters: ReactNode;
  selection: string;
}) {
  const [tab, setTab] = useState("combos");
  useEffect(() => setTab("combos"), [selection]);
  return (
    <section className="study-inspector">
      <div role="tablist" aria-label={studyText("combosAndFilters")}>
        <button
          role="tab"
          aria-selected={tab === "combos"}
          onClick={() => setTab("combos")}
        >{studyText("comboDetails")}</button>
        <button
          role="tab"
          aria-selected={tab === "filters"}
          onClick={() => setTab("filters")}
        >{studyText("filter")}</button>
      </div>
      <div role="tabpanel" hidden={tab !== "combos"}>
        {children}
      </div>
      <div role="tabpanel" hidden={tab !== "filters"}>
        {filters}
      </div>
    </section>
  );
}
