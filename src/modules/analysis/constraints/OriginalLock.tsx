import { useLayoutEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useProductLocale } from "../../../i18n/product-locale";
import { Dialog } from "../../../shared/ui";
import { readVisit, resumeVisit } from "../archive-visit";
import { url } from "../study-file-info";
import {
  comparisonAt,
  located,
  originalPath,
  type Pair,
} from "./lock-navigation";
import { research } from "./research";

export function OriginalLock({ pair }: { pair: Pair }) {
  const en = useProductLocale().locale === "en";
  const navigate = useNavigate();
  const state = useLocation().state;
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => active.current?.abort(), []);

  async function open() {
    if (active.current) return;
    const task = (active.current = new AbortController());
    setBusy(true);
    setFailed(false);
    try {
      const { before } = await research(
        "node.compare",
        {
          ...pair,
          requireRelation: "direct-derivation",
          includeValues: false,
        },
        comparisonAt(pair),
        task.signal,
      );
      if (task.signal.aborted) return;
      const node = await research(
        "node.locate",
        {
          studyId: pair.studyId,
          path: pair.path,
        },
        located,
        task.signal,
      );
      if (task.signal.aborted) return;
      const path = originalPath(node, before);
      if (path === undefined) throw Error("Source node mismatch");
      const archiveVisit =
        readVisit(state?.lockOrigin, "study-" + pair.studyId, path) ??
        resumeVisit(pair.studyId, path);
      void navigate(url(pair.studyId) + "&offlinePath=" + path, {
        state: { archiveVisit },
      });
    } catch {
      if (!task.signal.aborted) setFailed(true);
    } finally {
      active.current = null;
      if (!task.signal.aborted) setBusy(false);
    }
  }

  const label = en ? "Original lock point" : "回原解锁点";
  return (
    <>
      <button type="button" data-return-original disabled={busy} onClick={open}>
        {busy ? (en ? "Checking source…" : "正在核对原解…") : label}
      </button>
      {failed && (
        <Dialog title={label} onClose={() => setFailed(false)}>
          <div className="rl-archive-info">
            <p role="alert">
              {en
                ? "Could not verify the original study and lock point. Check that the original is still in the library. This derived study remains open."
                : "无法核对原解与锁点。请确认原解仍在研究库中。当前派生档已保留。"}
            </p>
            <button type="button" onClick={open}>
              {en ? "Retry" : "重试"}
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}
