import { studyText } from "../../i18n/study-copy";
import { LoadingPlaceholder } from "../../shared/LoadingPlaceholder";
import s from "./StudyLibraryPanel.module.css";
import { useEffect, useState } from "react";
import type {
  StudyRecord,
  StudyCatalogEntry,
  StudyCatalogPage,
} from "./study-library";
import type { RealTool } from "./real-domain";

export function StudyLibraryPanel({
  current,
  name,
  onName,
  onSave,
  onNew,
  call,
}: {
  current?: StudyRecord;
  name: string;
  onName: (name: string) => void;
  onSave: (copy: boolean) => Promise<void>;
  onNew: () => void;
  call: <T>(tool: RealTool, input?: Record<string, unknown>) => Promise<T>;
}) {
  const [studies, setStudies] = useState<StudyCatalogEntry[]>([]);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [total, setTotal] = useState<number>();
  const [catalogError, setCatalogError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    setCatalogError("");
    call<StudyCatalogPage>("real_study_list")
      .then((v) => {
        if (active) {
          setStudies(v.items);
          setNextOffset(v.nextOffset);
          setTotal(v.total);
        }
      })
      .catch((e) => {
        if (active) setCatalogError(String(e));
      });
    return () => {
      active = false;
    };
  }, [current?.id, current?.version, call, attempt]);
  async function save(copy: boolean) {
    setBusy(true);
    setError("");
    try {
      await onSave(copy);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      className={s.panel}
      aria-label={studyText("independentStudyDirectory")}
    >
      <h2>{studyText("independentStudy")}</h2>
      <div className={s.controls}>
        <button onClick={onNew}>{studyText("newStudy")}</button>
        <label>
          {studyText("studyName")}{" "}
          <input
            aria-label={studyText("studyName")}
            value={name}
            maxLength={200}
            onChange={(e) => onName(e.target.value)}
          />
        </label>
        <button
          disabled={busy || !name.trim()}
          onClick={() => void save(false)}
        >
          {studyText("saveStudy")}
        </button>
        <button disabled={busy || !name.trim()} onClick={() => void save(true)}>
          {studyText("duplicateAsACustomStudy")}
        </button>
      </div>
      {current && (
        <p>
          {studyText("savedVersions")}
          {current.version} ·{" "}
          {new Date(current.updated).toLocaleString("zh-CN")}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <details open>
        <summary>
          {studyText("openStudyLibrary")}
          {total ?? "…"}）
        </summary>
        {catalogError && (
          <p role="alert">
            {catalogError}{" "}
            <button
              type="button"
              onClick={() => setAttempt((value) => value + 1)}
            >
              {studyText("retryLoading")}
            </button>
          </p>
        )}
        {total === undefined && !catalogError && (
          <LoadingPlaceholder rows={2} />
        )}
        {total === 0 && !catalogError && (
          <p>{studyText("noStudiesSavedYet")}</p>
        )}
        {studies.map((v) => (
          <article className="hu-saved-entry" key={v.id}>
            <a
              className={s.saved}
              href={`/solver/real?study=${encodeURIComponent(v.id)}`}
            >
              <strong>{v.name}</strong> ·{" "}
              {
                {
                  solution: studyText("solvedStudyAvailable"),
                  job: studyText("jobSubmitted"),
                  draft: studyText("draftUnsolved"),
                  "missing-artifact": studyText("nativeArtifactMissing"),
                }[v.status]
              }{" "}
              · v{v.version}
              <small style={{ display: "block" }}>
                {studyText("huNlheOopIpNoRake")}{" "}
                {v.catalog.stack === undefined
                  ? studyText("inputsNotPinned")
                  : studyText(
                      "effectiveStack0BbRootPot1Bb",
                      v.catalog.stack / 100,
                      v.catalog.pot! / 100,
                    )}{" "}
                · {v.catalog.quality}
              </small>
              <small>{v.catalog.missing.join("；")}</small>
            </a>
            <details>
              <summary>{studyText("inputsTreeAndEngineVersion")}</summary>
              <small style={{ display: "block", overflowWrap: "anywhere" }}>
                {studyText("input")}
                {v.catalog.inputHash ?? studyText("notPinned")}
                {studyText("tree")}{" "}
                {v.catalog.treeHash ?? studyText("notPinned")}
                {studyText("model")}{" "}
                {v.catalog.queryModel ?? studyText("notSolved")}
                {studyText("engine")}{" "}
                {v.catalog.engineCommit ?? studyText("notSolved")}
              </small>
            </details>
          </article>
        ))}
        {nextOffset !== null && (
          <button
            onClick={() =>
              void call<StudyCatalogPage>("real_study_list", {
                offset: nextOffset,
              })
                .then((v) => {
                  setStudies([...studies, ...v.items]);
                  setNextOffset(v.nextOffset);
                })
                .catch((e) => setError(String(e)))
            }
          >
            {studyText("loadMoreStudies")}
          </button>
        )}
      </details>
    </section>
  );
}
