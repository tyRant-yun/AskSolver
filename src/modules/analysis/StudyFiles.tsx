import { setupDiagnostic } from "../../i18n/study-setup";
import { studyText } from "../../i18n/study-copy";
import { useProductLocale } from "../../i18n/product-locale";
import { useState, useRef, useEffect } from "react";
import { residentRequest, type ResidentKey } from "./gpu-adapter";
import type { ResidentCatalog } from "../../../runtime/engines/resident-flop";
import { connectAnalysis } from "./client";
import { useOfflineTurnCatalog } from "./OfflineTurnStudyList";
import { storageVerificationLabel } from "../../../contracts/solver/storage-target";
import { studyQuality } from "../../../contracts/study-quality";
import { Board } from "../../shared/ui";
import { ResearchAccess } from "./ResearchAccess";
import { trial, call } from "./compact-api";
import "./compact-trial.css";
import { size, url } from "./study-file-info";
type Entry = {
  path?: string;
  title: string;
  trash?: boolean;
  created: string;
  available: boolean;
  unsupportedProfile?:boolean;
  receipt: {
    board: string[];
    source: string;
    sourceManifestSha256?: string;
    mode: string;
    manifestSha256: string;
    rounds: number;
    targetMet?: boolean;
    strategyEncoding?: string;
    analysisProfile?:"fixed-policy-lazy/1";
    referencePolicy?: string;
    scoreSource?: "physical" | "training" | null;
    audited?: boolean;
    storageVerification?:unknown;
    valueCoverage?:unknown;
    halfCbb?: number;
    pot: number;
    archiveBytes: number;
    nodes: number;
  };
};
type Catalog = { revision?: string; entries: Entry[]; home: string; cap: number; threads: number };

export function TrialLibrary({
  openGpu,
}: { openGpu?: (key: ResidentKey) => void } = {}) {
  const { t, locale } = useProductLocale();
  const modeNames: Record<string, string> = {standard:t("standard"),compact:t("compact"),full:t("full"),s2:"S2",s1:"S1"};
  const offline = useOfflineTurnCatalog();
  const [gpu, setGpu] = useState<ResidentCatalog>([]),
    [gpuError, gpuNote] = useState(""),
    [source, selectSource] = useState("all"),
    [canArchive,setCanArchive]=useState(false);
  useEffect(() => {
    let active = true;
    void connectAnalysis()
      .then((c) => {
        if(active)setCanArchive(c.residentDirectFull===true);
        return c.residentFlop
          ? residentRequest<ResidentCatalog>({ op: "catalog" })
          : [];
      })
      .then((list) => {
        if (active) setGpu(list);
      })
      .catch(() => {
        if (active) gpuNote(studyText("couldNotReadGpuArchiveDirectory"));
      });
    return () => {
      active = false;
    };
  }, []);

  const [modes, setModes] = useState<Record<string, "full" | "standard" | "compact">>({});
  const [book, set] = useState<Catalog>(),
    [filter, search] = useState(""),
    [trash, showTrash] = useState(false),
    [msg, note] = useState(""),
    [busy, wait] = useState(false),
    [editing, edit] = useState(""),
    [rename, type] = useState("");
  async function manageGpu(
    a: ResidentCatalog[number],
    action: "rename" | "export" | "trash" | "restore" | "recover" | "archive",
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
        const result=await residentRequest<{study?:string}>({...key,op:"recover"});
        setGpu(await residentRequest<ResidentCatalog>({op:"catalog"}));
        if(result.study){
          set(await call("list"));offline.reload();
          note(studyText("fullStudyRestoredAndRegistered"));
        }else note(a.rawStrategyOnly?studyText("originalStrategyRestoredGenerateAFullStudyWithout"):studyText("strategyVerifiedReadyToOpen"));
      } else if(action==="archive"){
        const mode = modes[a.id] ?? a.requestedArchive ?? "full";
        const label = modeNames[mode];
        note(studyText("creatingA0ArchiveFromTheStoredStrategy", label));
        await residentRequest({...key,op:"archive",...(mode==="full"?{}:{storageMode:mode})},p=>note(
          p.rounds===p.limit?studyText("verifyingAndRegisteringTheFullTree"):studyText("creating0Archive12", label, p.rounds, p.limit)));
        set(await call("list")); offline.reload();
        note(studyText("value0TreeSavedOriginalStrategyRetained", label));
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
  const exec = async (
    op: string,
    params: Record<string, unknown> = {},
    file?: File,
  ) => {
    wait(true);
    note(file ? t("loadingImport") : "");
    try {
      const value = await call(op, params, file);
      if (op === "export") note(studyText("exportedTo") + value.path);
      else {
        set(value);
        if (file) {
          showTrash(false);
          search("");
          selectSource("all");
          note(t("verifiedImport"));
        }
      }
      edit("");
    } catch (e) {
      note(String(e));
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
    if (!trial || !book?.revision || busy || editing) return;
    let active = true;
    let timer = 0;
    async function refresh() {
      try {
        if (!document.hidden) {
          const next: Catalog | null = await call("list", { ifRevision: book?.revision });
          if (active && next) set(old => old === book ? next : old);
        }
      } catch {
        if (active) note(studyText("libraryRefreshFailedRetrying"));
      } finally {
        if (active) timer = window.setTimeout(refresh, 1500);
      }
    }
    timer = window.setTimeout(refresh, 1500);
    return () => { active = false; window.clearTimeout(timer); };
  }, [book, busy, editing]);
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
      (trash || bySource(r.receipt.source === "GPU" ? "gpu" : "cpu")) &&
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
  const used = all.reduce((n, x) => n + x.receipt.archiveBytes, 0);
  return (
    <section className="compact-shelf study-files">
      <div className="cs-row">
        <a href="/solver/real?new=1">{t("newStudy")}</a>
        {trial && <ResearchAccess />}
        {trial && (
          <>
            <button disabled={busy} onClick={() => input.current?.click()}>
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
                (all.filter((x) => x.trash).length +
                  gpu.filter((x) => x.trash).length)}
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
            <option value="offline">{t("offline")}</option>
          </select>
        )}
        <input
          type="search"
          value={filter}
          placeholder={t("search")}
          onChange={(e) => search(e.target.value)}
        />
        <span>{total} {t(total === 1 ? "singleStudy" : "studyCount")} </span>
      </div>
      {msg && <p role="status">{setupDiagnostic(msg)}</p>}
      {gpuError && <p role="alert">{setupDiagnostic(gpuError)}</p>}
      {!!offline.failures.length && (
        <p role="alert">{offline.failures.join("、")}{studyText("readFailed")}</p>
      )}
      {!!offline.skipped && <p>{studyText("found")}{offline.skipped}{studyText("archivesThatFailedVerification")}</p>}
      {!offline.loading && !busy && !total && (
        <p>{filter ? t("noMatches") : trash ? t("emptyTrash") : t("empty")}</p>
      )}
      {policies.map((a) => {
        const tree = linked(a);
        const selectedMode = modes[a.id] ?? a.requestedArchive ?? "full";
        const selectedTree = selectedMode !== "full" && all.find(e => e.available && !e.trash &&
          e.receipt.source === "GPU" && !e.receipt.analysisProfile && e.receipt.mode === selectedMode && e.receipt.sourceManifestSha256 === a.manifest);
        return (
          <article key={a.id} data-kind="gpu">
            <div className="cs-row">
              <strong>
                {a.saved?.name || (a.rawStrategyOnly?studyText("gpuStrategySource"):studyText("flopStudy")) + a.board.join(" ")}
              </strong>
              <span>
                GPU · {a.algorithm} · {a.pending ? studyText("pendingVerification") : a.rounds + studyText("iterations")}{a.rawStrategyOnly&&!tree?studyText("originalStrategy"):""}
              </span>
            </div>
            <div className="cs-row">
              <Board cards={a.board} small />
              {a.pending ? (
                <>
                  <span title={a.recoveryCode==="save-timeout"?studyText("saveTimedOut"):a.recoveryCode==="save-rejected"?studyText("saveVerificationFailed"):a.recoveryCode==="save-io"?studyText("fileWriteError"):a.recoveryCode==="product-publication"?studyText("verificationBeforeRegistrationFailed"):undefined}>{a.recoveryKind==="quarantined-full"?studyText("fullCandidateQuarantined"):
                    a.recoveryKind==="frozen-policy"?studyText("fullSaveFailedStrategyRetained"):
                    a.recoveryKind?studyText("fullRetainedAwaitingRegistration"):studyText("strategySavedAwaitingVerification")} · {size(a.archiveBytes)}</span>
                  {a.recoveryKind!=="quarantined-full"&&<button disabled={busy || !a.compatible} onClick={()=>void manageGpu(a,"recover")}>
                    {a.recoveryKind==="frozen-policy"?studyText("recoverStrategySource"):studyText("verifyAgain")}
                  </button>}
                </>
              ) : editing === a.id ? (
                <>
                  <input
                    aria-label={t("gpuName")}
                    maxLength={96}
                    value={rename}
                    onChange={(e) => type(e.target.value)}
                  />
                  <button
                    disabled={busy || !rename.trim()}
                    onClick={() => void manageGpu(a, "rename")}
                  >
                    {t("saveName")}
                  </button>
                  <button onClick={() => edit("")}>{t("cancel")}</button>
                </>
              ) : trash ? (
                <button
                  disabled={busy}
                  onClick={() => void manageGpu(a, "restore")}
                >
                  {t("restore")}
                </button>
              ) : (
                <>
                  {tree && <a href={externalUrl(tree)}>{t("fullStudy")}</a>}
                  {selectedTree && <a href={url(selectedTree.receipt.manifestSha256)}>{studyText("open")}{modeNames[selectedMode]}{studyText("fullTreeArchive")}</a>}
                  {(a.rawStrategyOnly || a.requestedArchive) && a.compatible && canArchive && (
                    <>
                      <select aria-label={studyText("fullTreeArchiveFormat")} disabled={busy} value={selectedMode}
                        onChange={e => setModes({...modes,[a.id]:e.target.value as "full"|"standard"|"compact"})}>
                        <option value="full">{studyText("fullLossless")}</option>
                        <option value="standard">{studyText("standardHighPrecisionRiverQuantization")}</option>
                        <option value="compact">{studyText("compactQuantizedRiverStrategy")}</option>
                      </select>
                      <button disabled={busy || !!selectedTree || (!!tree && selectedMode==="full")}
                        title={studyText("preservesAllActionsAndRiverCardsEvEq")}
                        onClick={()=>void manageGpu(a,"archive")}>{studyText("generateFullTreeArchive")}</button>
                    </>
                  )}
                  {a.compatible ? (
                    <button
                      className="open-policy"
                      onClick={() => {
                        if (a.saved)
                          try {
                            localStorage.setItem(
                              "riverline.gpu.path." + a.id,
                              JSON.stringify(a.saved.path),
                            );
                          } catch {}
                        if (openGpu)
                          openGpu({ id: a.id, manifest: a.manifest });
                        else
                          location.assign(
                            "/solver/real?new=1#gpu=" + a.id + "." + a.manifest,
                          );
                      }}
                    >
                      {a.rawStrategyOnly?t("viewPolicy"):t("enterStudy")}
                    </button>
                  ) : (
                    <a href={"/solver/real?new=1&reuseGpu=" + a.id}>{studyText("legacyReuseInputs")}</a>
                  )}
                  <button
                    disabled={busy}
                    onClick={() => {
                      edit(a.id);
                      type(a.saved?.name || "GPU · " + a.board.join(" "));
                    }}
                  >
                    {t("rename")}
                  </button>
                  {a.compatible && (
                    <button
                      disabled={busy}
                      onClick={() => void manageGpu(a, "export")}
                    >
                      {t("export")}
                    </button>
                  )}
                  <button
                    disabled={busy}
                    onClick={() => void manageGpu(a, "trash")}
                  >
                    {t("toTrash")}
                  </button>
                </>
              )}
            </div>
            {!a.pending&&a.rawStrategyOnly&&!tree&&<small>{studyText("theOriginalStrategyDependsOnItsGpuVersion")}</small>}
          </article>
        );
      })}
      {mounted.map((e) => (
        <article key={(e.profile ?? "") + e.key}>
          <div className="cs-row">
            <strong>{e.label}</strong>
            <span>{t("readOnly")}</span>
          </div>
          <div className="cs-row">
            <Board cards={e.board} small />
            <a href={externalUrl(e)}>{t("open")}</a>
          </div>
        </article>
      ))}
      {rows.map((r) => {
        const a = r.receipt,
          k = a.manifestSha256;
        return (
          <article key={k} data-kind="managed">
            <div className="cs-row">
              <strong>{r.title}</strong>
              <span>
                {a.source} · {a.analysisProfile?(locale==="en"?"Policy-first":"策略优先"):modeNames[a.mode]} · {size(a.archiveBytes)}
                {a.source === "Node Lock" && " · " + k.slice(0, 8)}
              </span>
            </div>
            <div className="file-subline">
              <Board cards={a.board} small /> {a.nodes.toLocaleString(locale)} {t("nodeCount")} ·{" "}
              {a.rounds==null?"":a.rounds+" "+t("rounds")+" "}
              {a.referencePolicy === "decoded" ? studyText("decodedStrategy") :
                a.strategyEncoding?.startsWith("river-positive-simplex/") ? studyText("quantizedRiverStrategy") :
                !a.strategyEncoding && a.mode === "compact" && a.board.length === 3 ? studyText("verifyPrecisionBeforeNodeLocking") : ""}
              {studyQuality(a, a.pot, locale)}
              {a.storageVerification!==undefined&&<span> · {storageVerificationLabel(a.storageVerification,locale,a.valueCoverage)}</span>}
            </div>
            <div className="cs-row">
              <small>{new Date(r.created).toLocaleString(locale)}</small>
              {editing === k ? (
                <>
                  <input
                    aria-label={t("name")}
                    maxLength={100}
                    value={rename}
                    onChange={(e) => type(e.target.value)}
                  />
                  <button
                    disabled={busy || !rename.trim()}
                    onClick={() =>
                      void exec("rename", { key: k, name: rename })
                    }
                  >
                    {t("saveName")}
                  </button>
                  <button onClick={() => edit("")}>{t("cancel")}</button>
                </>
              ) : trash ? (
                <button
                  disabled={busy}
                  onClick={() => void exec("restore", { key: k })}
                >
                  {t("restore")}
                </button>
              ) : (
                <>
                  {r.available ? (
                    <>
                      {r.path && (
                        <a href={url(k) + "&offlinePath=" + r.path}>{t("resume")}</a>
                      )}
                      <a href={url(k)}>{t("open")}</a>
                    </>
                  ) : (
                    <span>{r.unsupportedProfile?(locale==="en"?"Reader unavailable":"此档案读取功能未启用"):t("missing")}</span>
                  )}
                  <button
                    onClick={() => {
                      edit(k);
                      type(r.title);
                    }}
                  >
                    {t("rename")}
                  </button>
                  <button
                    disabled={busy || !r.available}
                    onClick={() => void exec("export", { key: k })}
                  >
                    {t("export")}
                  </button>
                  <button
                    disabled={busy}
                    onClick={() => void exec("trash", { key: k })}
                  >
                    {t("toTrash")}
                  </button>
                </>
              )}
            </div>
          </article>
        );
      })}
      {book && (
        <div className="cs-row">
          <small title={book.home}>{studyText("managedStorage")}{size(used)} / {size(book.cap)}
          </small>
          <button onClick={() => void exec("folder")}>{t("openFolder")}</button>
        </div>
      )}
    </section>
  );
}
