import { Link } from "react-router-dom";
import { setupDiagnostic } from "../../i18n/study-setup";
import { studyText } from "../../i18n/study-copy";
import { useProductLocale } from "../../i18n/product-locale";
import { useState, useRef, useEffect, useCallback } from "react";
import { StudyRecoveryShelf } from "./StudyRecoveryShelf";
import { residentRequest, type ResidentKey } from "./gpu-adapter";
import type { ResidentCatalog } from "../../../runtime/engines/resident-flop";
import { connectAnalysis } from "./client";
import { useOfflineTurnCatalog } from "./OfflineTurnStudyList";
import { storageVerificationLabel } from "../../../contracts/solver/storage-target";
import { studyQuality } from "../../../contracts/study-quality";
import { LoadingPlaceholder } from "../../shared/LoadingPlaceholder";
import { StudyFileMenu, StudyFileRow } from "./StudyFileRow";
import { ResearchAccess } from "./ResearchAccess";
import { trial, call } from "./compact-api";
import { useDesktopActivity } from "../../app/DesktopActivity";
import "./compact-trial.css";
import { size, url } from "./study-file-info";
import { resumeVisit } from "./archive-visit";
type Entry = {
  path?: string;
  title: string;
  trash?: boolean;
  created: string;
  available: boolean;
  unsupportedProfile?: boolean;
  receipt: {
    board: string[];
    source: string;
    sourceManifestSha256?: string;
    mode: string;
    manifestSha256: string;
    rounds: number;
    targetMet?: boolean;
    strategyEncoding?: string;
    analysisProfile?: "fixed-policy-lazy/1";
    referencePolicy?: string;
    scoreSource?: "physical" | "training" | null;
    audited?: boolean;
    storageVerification?: unknown;
    valueCoverage?: unknown;
    halfCbb?: number;
    pot: number;
    archiveBytes: number;
    nodes: number;
  };
};
type Catalog = {
  revision?: string;
  entries: Entry[];
  home: string;
  space?: { usedBytes: number; availableBytes: number };
  threads: number;
};

export function TrialLibrary({
  openGpu,
}: { openGpu?: (key: ResidentKey) => void } = {}) {
  const { t, locale } = useProductLocale();
  const modeNames: Record<string, string> = {
    standard: t("standard"),
    compact: t("compact"),
    full: t("full"),
    s2: "S2",
    s1: "S1",
  };
  const offline = useOfflineTurnCatalog();
  const [readingGpu, setReadingGpu] = useState(true);
  const [libraryFailure, setLibraryFailure] = useState("");
  const [gpu, setGpu] = useState<ResidentCatalog>([]),
    [gpuError, gpuNote] = useState(""),
    [source, selectSource] = useState("all");
  useEffect(() => {
    let active = true;
    void connectAnalysis()
      .then((c) => {
        return c.residentFlop
          ? residentRequest<ResidentCatalog>({ op: "catalog" })
          : [];
      })
      .then((list) => {
        if (active) setGpu(list);
      })
      .catch(() => {
        if (active) gpuNote(studyText("couldNotReadGpuArchiveDirectory"));
      })
      .finally(() => {
        if (active) setReadingGpu(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const [book, set] = useState<Catalog>(),
    [filter, search] = useState(""),
    [trash, showTrash] = useState(false),
    [msg, note] = useState(""),
    [busy, wait] = useState(false),
    [recovering, setRecovering] = useState(false),
    [editing, edit] = useState(""),
    [rename, type] = useState("");
  async function manageGpu(
    a: ResidentCatalog[number],
    action: "rename" | "export" | "trash" | "restore" | "recover",
  ) {
    wait(true);
    note("");
    try {
      const key = { id: a.id, manifest: a.manifest };
      if (action === "export") {
        const result = await residentRequest<{ folder: string }>({
          ...key,
          op: "export",
        });
        note(studyText("exportedTo") + result.folder);
      } else if (action === "recover") {
        const result = await residentRequest<{ study?: string }>({
          ...key,
          op: "recover",
        });
        setGpu(await residentRequest<ResidentCatalog>({ op: "catalog" }));
        if (result.study) {
          set(await call("list"));
          offline.reload();
          note(studyText("fullStudyRestoredAndRegistered"));
        } else note(studyText("strategyVerifiedReadyToOpen"));
      } else {
        await residentRequest({
          ...key,
          op: "manage",
          action,
          name: action === "rename" ? rename : undefined,
        });
        setGpu(await residentRequest<ResidentCatalog>({ op: "catalog" }));
        offline.reload();
        edit("");
      }
    } catch (e) {
      note(String(e));
    } finally {
      wait(false);
    }
  }
  const input = useRef<HTMLInputElement>(null);
  const nativeImport = useDesktopActivity()?.snapshot.nativeImport;
  const exec = async (
    op: string,
    params: Record<string, unknown> = {},
    file?: File | { native: "zh-CN" | "en" },
  ) => {
    wait(true);
    if (op === "list") setLibraryFailure("");
    note(file ? t("loadingImport") : "");
    try {
      const value = await call(op, params, file);
      if (file && value === undefined) {
        note("");
        return;
      }
      if (op === "export") note(studyText("exportedTo") + value.path);
      else {
        set(value);
        setLibraryFailure("");
        if (file) {
          showTrash(false);
          search("");
          selectSource("all");
          note(t("verifiedImport"));
        }
      }
      edit("");
    } catch (e) {
      if (op === "list") setLibraryFailure(String(e));
      else note(String(e));
    } finally {
      wait(false);
    }
  };
  useEffect(() => {
    if (trial) void exec("list");
  }, []);
  // External clients can publish while the shelf is open. The revision check is
  // constant-time and fetches no bookmarks or file metadata until a change.
  useEffect(() => {
    if (!trial || !book?.revision || busy || recovering || editing) return;
    let active = true;
    let timer = 0;
    async function refresh() {
      try {
        if (!document.hidden) {
          const next: Catalog | null = await call("list", {
            ifRevision: book?.revision,
          });
          if (active && next) set((old) => (old === book ? next : old));
        }
      } catch {
        if (active) note(studyText("libraryRefreshFailedRetrying"));
      } finally {
        if (active) timer = window.setTimeout(refresh, 1500);
      }
    }
    timer = window.setTimeout(refresh, 1500);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [book, busy, recovering, editing]);
  const reloadOffline = useRef(offline.reload);
  reloadOffline.current = offline.reload;
  const refreshRecoveries = useCallback(async () => {
    const c = await connectAnalysis();
    if (trial) set(await call("list"));
    if (c.residentFlop)
      setGpu(await residentRequest<ResidentCatalog>({ op: "catalog" }));
    reloadOffline.current();
  }, []);
  const all = book?.entries ?? [];

  const match = (text: string) =>
    text
      .toLowerCase()
      .replace(/\s/g, "")
      .includes(filter.toLowerCase().replace(/\s/g, ""));
  const bySource = (kind: string) => source === "all" || source === kind;
  const rows = all.filter(
    (r) =>
      !!r.trash === trash &&
      (trash ||
        bySource(
          r.receipt.source === "GPU"
            ? "gpu"
            : r.receipt.source === "Node Lock"
              ? "lock"
              : "cpu",
        )) &&
      match(r.title + r.receipt.board.join("")),
  );
  const external = offline.entries.filter(
    (e) =>
      !all.some(
        (a) =>
          a.available &&
          !a.trash &&
          "study-" + a.receipt.manifestSha256 === e.key,
      ),
  );
  const externalUrl = (e: (typeof external)[number]) =>
    "/solver/real?new=1&offlineStudy=" +
    encodeURIComponent(e.key) +
    (e.profile ? "&offlineProfile=" + e.profile : "");
  const policies =
    !trash && !bySource("gpu")
      ? []
      : gpu.filter(
          (a) =>
            !!a.trash === trash &&
            match((a.saved?.name ?? a.algorithm) + a.board.join("")),
        );
  const linked = (a: ResidentCatalog[number]) =>
    external.find(
      (e) => e.sourcePolicy === a.manifest && e.scope === "complete-tree",
    );
  const mounted =
    trash || !bySource("offline")
      ? []
      : external.filter(
          (e) =>
            !policies.some((a) => linked(a) === e) &&
            match(e.label + e.board.join("")),
        );
  const total = rows.length + policies.length + mounted.length;
  const discarded =
    all.filter((item) => item.trash).length +
    gpu.filter((item) => item.trash).length;
  const loading =
    (trial && !book && !libraryFailure) || offline.loading || readingGpu;
  const failed = !!libraryFailure || !!gpuError || !!offline.failures.length;
  const locked = busy || recovering;
  const editor = (title: string, length: number, save: () => void) => (
    <form
      className="file-rename"
      onSubmit={(event) => {
        event.preventDefault();
        if (!locked && rename.trim()) save();
      }}
    >
      <input
        autoFocus
        aria-label={title}
        maxLength={length}
        value={rename}
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => type(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.stopPropagation();
            if (!locked) edit("");
          }
        }}
      />
      <button type="submit" disabled={locked || !rename.trim()}>
        {t("saveName")}
      </button>
      <button type="button" disabled={locked} onClick={() => edit("")}>
        {t("cancel")}
      </button>
    </form>
  );
  return (
    <section className="compact-shelf study-files" aria-busy={loading}>
      <div className="cs-row">
        <a href="/solver/real?new=1">{t("newStudy")}</a>
        {trial && <ResearchAccess />}
        {trial && (
          <>
            <button
              disabled={busy || recovering}
              onClick={() =>
                nativeImport
                  ? void exec("import", {}, { native: locale })
                  : input.current?.click()
              }
            >
              {t("import")}
            </button>
            <input
              hidden
              ref={input}
              type="file"
              multiple
              accept=".rls,.json"
              onChange={async (e) => {
                const files = Array.from(e.target.files ?? []);
                e.target.value = "";
                const f = files.find((x) =>
                    x.name.toLowerCase().endsWith(".rls"),
                  ),
                  j = files.find((x) => x.name.toLowerCase().endsWith(".json"));
                if (!f || !j || files.length !== 2 || j.size > 1024 * 1024) {
                  note(t("needFiles"));
                  return;
                }
                try {
                  const r = JSON.parse(await j.text());
                  await exec(
                    "import",
                    {
                      digest: r.manifestSha256,
                      name: r.title || f.name.slice(0, -4),
                    },
                    f,
                  );
                } catch {
                  note(t("invalidReceipt"));
                }
              }}
            />
          </>
        )}
        {(trial || gpu.length > 0) && (
          <button
            onClick={() => {
              showTrash(!trash);
              search("");
              selectSource("all");
              edit("");
            }}
          >
            {trash
              ? t("backLibrary")
              : t("trash") +
                (!loading && discarded ? " (" + discarded + ")" : "")}
          </button>
        )}
      </div>
      <div className="cs-row library-search">
        {!trash && (
          <select
            aria-label={t("source")}
            value={source}
            onChange={(e) => selectSource(e.target.value)}
          >
            <option value="all">{t("all")}</option>
            <option value="cpu">{t("cpuImported")}</option>
            <option value="gpu">GPU</option>
            <option value="lock">Node Lock</option>
            <option value="offline">{t("offline")}</option>
          </select>
        )}
        <input
          type="search"
          aria-label={t("search")}
          value={filter}
          placeholder={t("search")}
          onChange={(e) => search(e.target.value)}
        />
        <span className="file-count" aria-live="polite">
          {loading
            ? studyText("navLoading")
            : failed && !total
              ? "—"
              : total + " " + t(total === 1 ? "singleStudy" : "studyCount")}
        </span>
      </div>
      {!trash && (
        <StudyRecoveryShelf
          cpuEnabled={trial}
          disabled={busy}
          refreshLibrary={refreshRecoveries}
          onBusy={setRecovering}
        />
      )}
      {msg && <p role="status">{setupDiagnostic(msg)}</p>}
      {libraryFailure && (
        <p role="alert">
          {setupDiagnostic(libraryFailure)}{" "}
          <button
            type="button"
            disabled={locked}
            onClick={() => void exec("list")}
          >
            {studyText("retryLoading")}
          </button>
        </p>
      )}
      {gpuError && <p role="alert">{setupDiagnostic(gpuError)}</p>}
      {!!offline.failures.length && (
        <p role="alert">
          {offline.failures.join("、")}
          {studyText("readFailed")}
        </p>
      )}
      {!!offline.skipped && (
        <p>
          {studyText("found")}
          {offline.skipped}
          {studyText("archivesThatFailedVerification")}
        </p>
      )}
      {!total &&
        (loading ? (
          <LoadingPlaceholder rows={4} />
        ) : (
          !failed &&
          !busy && (
            <p>
              {filter ? t("noMatches") : trash ? t("emptyTrash") : t("empty")}
            </p>
          )
        ))}
      {total > 0 && (
        <div className="file-list">
          {policies.map((a) => {
            const tree = linked(a);
            const name =
              a.saved?.name ||
              (a.rawStrategyOnly
                ? studyText("gpuStrategySource")
                : studyText("flopStudy")) + a.board.join(" ");
            const open = () => {
              if (a.saved)
                try {
                  localStorage.setItem(
                    "riverline.gpu.path." + a.id,
                    JSON.stringify(a.saved.path),
                  );
                } catch {}
              if (openGpu) openGpu({ id: a.id, manifest: a.manifest });
              else
                location.assign(
                  "/solver/real?new=1#gpu=" + a.id + "." + a.manifest,
                );
            };
            const label = a.rawStrategyOnly ? t("viewPolicy") : t("enterStudy");
            return (
              <StudyFileRow
                key={a.id}
                kind="gpu"
                name={name}
                board={a.board}
                label={label}
                warning={!!a.pending || !a.compatible}
                editing={editing === a.id}
                primary={
                  !a.pending && !trash && editing !== a.id && a.compatible
                    ? { open }
                    : undefined
                }
                info={
                  <>
                    GPU · {a.algorithm} ·{" "}
                    {a.pending
                      ? studyText("pendingVerification")
                      : a.rounds + studyText("iterations")}
                    {a.rawStrategyOnly && !tree
                      ? studyText("originalStrategy")
                      : ""}
                  </>
                }
                note={
                  a.pending ? (
                    <span
                      title={
                        a.recoveryCode === "save-timeout"
                          ? studyText("saveTimedOut")
                          : a.recoveryCode === "save-rejected"
                            ? studyText("saveVerificationFailed")
                            : a.recoveryCode === "save-io"
                              ? studyText("fileWriteError")
                              : a.recoveryCode === "product-publication"
                                ? studyText(
                                    "verificationBeforeRegistrationFailed",
                                  )
                                : undefined
                      }
                    >
                      {a.recoveryKind === "quarantined-full"
                        ? studyText("fullCandidateQuarantined")
                        : a.recoveryKind === "frozen-policy"
                          ? studyText("fullSaveFailedStrategyRetained")
                          : a.recoveryKind
                            ? studyText("fullRetainedAwaitingRegistration")
                            : studyText(
                                "strategySavedAwaitingVerification",
                              )}{" "}
                      · {size(a.archiveBytes)}
                    </span>
                  ) : (
                    a.rawStrategyOnly &&
                    !tree && (
                      <>
                        {locale === "en"
                          ? "Legacy policy. Read or export only."
                          : "历史策略源仅可读取或导出。"}{" "}
                        {studyText("theOriginalStrategyDependsOnItsGpuVersion")}
                      </>
                    )
                  )
                }
              >
                {a.pending ? (
                  a.recoveryKind !== "quarantined-full" && (
                    <button
                      disabled={locked || !a.compatible}
                      onClick={() => void manageGpu(a, "recover")}
                    >
                      {a.recoveryKind === "frozen-policy"
                        ? studyText("recoverStrategySource")
                        : studyText("verifyAgain")}
                    </button>
                  )
                ) : editing === a.id ? (
                  editor(t("gpuName"), 96, () => void manageGpu(a, "rename"))
                ) : trash ? (
                  <button
                    disabled={locked}
                    onClick={() => void manageGpu(a, "restore")}
                  >
                    {t("restore")}
                  </button>
                ) : (
                  <>
                    {tree && <Link to={externalUrl(tree)}>{t("fullStudy")}</Link>}
                    {!a.compatible && (
                      <a href={"/solver/real?new=1&reuseGpu=" + a.id}>
                        {studyText("legacyReuseInputs")}
                      </a>
                    )}
                    <StudyFileMenu
                      name={name}
                      busy={locked}
                      rename={() => {
                        edit(a.id);
                        type(a.saved?.name || "GPU · " + a.board.join(" "));
                      }}
                      exportFile={
                        a.compatible && (() => void manageGpu(a, "export"))
                      }
                      trash={() => void manageGpu(a, "trash")}
                    />
                  </>
                )}
              </StudyFileRow>
            );
          })}
          {mounted.map((e) => (
            <StudyFileRow
              key={(e.profile ?? "") + e.key}
              kind="external"
              board={e.board}
              name={e.label}
              info={t("readOnly")}
              primary={{ href: externalUrl(e) }}
            />
          ))}
          {rows.map((r) => {
            const a = r.receipt,
              k = a.manifestSha256;
            const precision =
              a.referencePolicy === "decoded"
                ? studyText("decodedStrategy")
                : a.strategyEncoding?.startsWith("river-positive-simplex/")
                  ? studyText("quantizedRiverStrategy")
                  : !a.strategyEncoding &&
                      a.mode === "compact" &&
                      a.board.length === 3
                    ? studyText("verifyPrecisionBeforeNodeLocking")
                    : "";
            const quality = studyQuality(a, a.pot, locale);
            const format = a.analysisProfile
              ? locale === "en"
                ? "Policy-first"
                : "策略优先"
              : modeNames[a.mode];
            const sizeInfo = [
              a.source,
              format,
              size(a.archiveBytes),
              a.source === "Node Lock" && k.slice(0, 8),
              a.nodes.toLocaleString(locale) + " " + t("nodeCount"),
              a.rounds != null && a.rounds + " " + t("rounds"),
            ]
              .filter(Boolean)
              .join(" · ");
            const note = [
              !r.available &&
                !trash &&
                (r.unsupportedProfile
                  ? locale === "en"
                    ? "Reader unavailable"
                    : "此档案读取功能未启用"
                  : t("missing")),
              precision,
              quality,
              a.storageVerification !== undefined &&
                storageVerificationLabel(
                  a.storageVerification,
                  locale,
                  a.valueCoverage,
                ),
            ]
              .filter(Boolean)
              .join(" · ");
            return (
              <StudyFileRow
                key={k}
                kind="managed"
                name={r.title}
                date={r.created}
                board={a.board}
                warning={!r.available || a.targetMet === false || !!precision}
                editing={editing === k}
                info={sizeInfo}
                note={note || undefined}
                primary={
                  r.available && !trash && editing !== k
                    ? { href: url(k) }
                    : undefined
                }
              >
                {editing === k ? (
                  editor(
                    t("name"),
                    100,
                    () => void exec("rename", { key: k, name: rename }),
                  )
                ) : trash ? (
                  <button
                    disabled={locked}
                    onClick={() => void exec("restore", { key: k })}
                  >
                    {t("restore")}
                  </button>
                ) : (
                  <>
                    {r.available && r.path && (
                      <Link to={url(k) + "&offlinePath=" + r.path}
                        state={{ archiveVisit: resumeVisit(k, r.path) }}>
                        {t("resume")}
                      </Link>
                    )}
                    <StudyFileMenu
                      name={r.title}
                      busy={locked}
                      rename={() => {
                        edit(k);
                        type(r.title);
                      }}
                      exportFile={
                        r.available && (() => void exec("export", { key: k }))
                      }
                      trash={() => void exec("trash", { key: k })}
                    />
                  </>
                )}
              </StudyFileRow>
            );
          })}
        </div>
      )}
      {book && (
        <div className="cs-row">
          <small title={book.home}>
            {book.space ? (
              <>
                {studyText("managedStorage")}
                {size(book.space.usedBytes)} ·{" "}
                {locale === "en" ? "Available " : "可用 "}
                {size(book.space.availableBytes)}
              </>
            ) : locale === "en" ? (
              "Storage space unknown"
            ) : (
              "存储空间未测得"
            )}
          </small>
          <button onClick={() => void exec("folder")}>{t("openFolder")}</button>
        </div>
      )}
    </section>
  );
}
