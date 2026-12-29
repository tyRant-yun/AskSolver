import { useEffect, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { ArchivedStudyView } from "../../../contracts/solver/offline-turn-source";
import { useProductLocale } from "../../i18n/product-locale";
import { Board, ComboCards, Dialog } from "../../shared/ui";
import { call } from "./compact-api";
import {
  positionWriter,
  rememberVisit,
  restoreInspection,
  type ArchiveVisit,
  type Inspection,
} from "./archive-visit";
import type { ResultRow } from "./ResultViews";
import "./archive-position.css";

const save = positionWriter((key, path) => call("position", { key, path }));
type Receipt = { path: string; status: "saving" | "saved" | "failed" };
type Entry = ArchiveVisit & { line?: string };

export function useArchivePosition(
  view: ArchivedStudyView | undefined,
  rows: ResultRow[],
  picked: Inspection | undefined,
  initial: ArchiveVisit | undefined,
  line: string,
) {
  const [entries, setEntries] = useState<Entry[]>(initial ? [initial] : []);
  const [receipt, setReceipt] = useState<Receipt>();
  const path = view?.path.join(".");
  const previous = entries.find(
    (e) => e.path === path && e.seat === view?.player,
  );
  const selection =
    picked ?? (view ? restoreInspection(previous, view, rows) : {});
  const { hand, combo } = selection;
  const key = view?.identity;
  useLayoutEffect(() => {
    if (!view || path == null || view.player == null) return;
    const item: Entry = {
      studyId: view.identity,
      path,
      physical: view.study.path,
      board: view.publicBoard,
      seat: view.player,
      hand,
      combo,
    };
    rememberVisit(item);
    setEntries((list) =>
      [
        { ...item, line },
        ...list.filter((e) => e.path !== path || e.seat !== item.seat),
      ].slice(0, 12),
    );
    const next = new URL(location.href);
    // Keep the router's key and any unrelated state, including unsaved inputs.
    if (next.searchParams.get("offlineStudy") !== view.key) return;
    next.searchParams.set("offlinePath", path);
    next.searchParams.set("offlineSeat", String(view.player));
    const state = history.state;
    history.replaceState(
      { ...state, usr: { ...state?.usr, archiveVisit: item } },
      "",
      next,
    );
  }, [view, path, hand, combo, line]);

  function submit() {
    if (!key || path == null) return;
    const attempt: Receipt = { path, status: "saving" };
    setReceipt(attempt);
    void save(key, path).then((ok) =>
      setReceipt((r) =>
        r === attempt ? { path, status: ok ? "saved" : "failed" } : r,
      ),
    );
  }
  useEffect(() => {
    if (path !== undefined && receipt?.path !== path) submit();
  }, [key, path, receipt?.path]);

  return {
    entries,
    selection,
    retry: submit,
    status:
      path === receipt?.path && receipt ? receipt.status : ("saving" as const),
  };
}

export function ArchivePosition({
  visits,
  go,
}: {
  visits: ReturnType<typeof useArchivePosition>;
  go: (entry: ArchiveVisit) => void;
}) {
  const en = useProductLocale().locale === "en";
  const [host, setHost] = useState<Element | null>(null);
  const { status, retry, entries } = visits;
  const label =
    status === "failed"
      ? en
        ? "Save failed"
        : "位置未记住"
      : status === "saving"
        ? en
          ? "Saving…"
          : "正在记住"
        : en
          ? "Line saved"
          : "已记住位置";
  const title = en ? "Recent positions" : "最近浏览位置";
  return (
    <>
      <button
        type="button"
        className="rl-position"
        data-position-status={status}
        aria-haspopup="dialog"
        aria-label={title + " · " + label}
        title={title}
        onClick={(event) =>
          setHost(
            event.currentTarget.closest(".rl-fixed-archive") ?? document.body,
          )
        }
      >
        <span aria-hidden="true">
          {status === "saved" ? "✓" : status === "failed" ? "!" : "…"}
        </span>
        <span aria-live="polite">{label}</span>
      </button>
      {host &&
        createPortal(
          <Dialog title={title} onClose={() => setHost(null)}>
            <div className="rl-visits">
              <p role="status">
                {status === "failed"
                  ? en
                    ? "The library could not confirm this position. Your study is unchanged."
                    : "研究库未确认当前位置。原研究不受影响。"
                  : status === "saving"
                    ? en
                      ? "Waiting for the library to confirm this line…"
                      : "正在等研究库确认当前行动线…"
                    : en
                      ? "The library remembers the action line. This window also remembers your seat and selection."
                      : "研究库记住行动线。本窗口还会保留席位和主动选择的组合。"}
                {status === "failed" && (
                  <button type="button" data-retry-position onClick={retry}>
                    {en ? "Retry save" : "重试保存位置"}
                  </button>
                )}
              </p>
              <ol>
                {entries.map((entry, i) => (
                  <li key={entry.path + ":" + entry.seat}>
                    <button
                      type="button"
                      disabled={i === 0}
                      aria-current={i === 0 ? "location" : undefined}
                      onClick={() => {
                        setHost(null);
                        go(entry);
                      }}
                    >
                      <Board cards={entry.board} small />
                      <span className="rl-visit-line">
                        <b>
                          {entry.seat === 0 ? "OOP" : "IP"} {entry.hand}
                        </b>
                        <span>{entry.line || (en ? "Root" : "起点")}</span>
                      </span>
                      {entry.combo && <ComboCards combo={entry.combo} />}
                      <span>
                        {i === 0 ? (en ? "Here" : "当前") : en ? "Go" : "回看"}
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
            </div>
          </Dialog>,
          host,
        )}
    </>
  );
}
