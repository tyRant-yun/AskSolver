import { useLayoutEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import type { ArchivedStudyView } from "../../../contracts/solver/offline-turn-source";
import { useProductLocale } from "../../i18n/product-locale";
import { readArchive } from "./archive-query";
import { archiveRangeDraft, copyAmounts } from "./studio-archive";
import styles from "./ArchiveRangeTransfer.module.css";

export function ArchiveRangeTransfer({
  view,
  profile,
}: {
  view: ArchivedStudyView;
  profile: string | null;
}) {
  const en = useProductLocale().locale === "en";
  const navigate = useNavigate();
  const pending = useRef<AbortController | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const identity = JSON.stringify([
    view.key,
    profile,
    view.path,
    view.publicBoard,
    view.player,
  ]);
  // An EQ/EV refresh on this position is harmless. A seat switch, navigation
  // or closing the details dialog invalidates the pending copy synchronously.
  useLayoutEffect(() => {
    setBusy(false);
    setError(false);
    return () => {
      pending.current?.abort();
      pending.current = undefined;
    };
  }, [identity]);
  const live = view.study.absoluteReach > 0;
  const amounts = copyAmounts(view);
  async function copy() {
    if (pending.current || !live) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError(false);
    try {
      const second = await readArchive(
        { study: view.key, profile, path: view.path.join(".") },
        controller.signal,
        view,
      );
      if (controller.signal.aborted) return;
      const studioDraft = archiveRangeDraft(view, second, en);
      navigate("/solver/real?new=1", { state: { studioDraft } });
    } catch {
      if (!controller.signal.aborted) setError(true);
    } finally {
      if (pending.current === controller) {
        pending.current = undefined;
        setBusy(false);
      }
    }
  }
  return (
    <div className={styles.copy}>
      <div>
        <strong>Range Studio</strong>
        <p>
          {!live
            ? en
              ? "No joint reach here. Choose a reached decision."
              : "这里没有联合到达量，请选择有到达的决策节点。"
            : amounts
              ? en
                ? "Copy this board, pot, stacks and unfiltered reach. Choose a new tree."
                : "复制公牌、底池、后手和未筛选的双方到达范围，行动树另设。"
              : en
                ? "Copy only this board and unfiltered reach. Enter a new pot and stack for an OOP start."
                : "只带入公牌和未筛选的双方到达范围。新局面由 OOP 先动，请另设底池和后手。"}
        </p>
        {error && (
          <p className={styles.error} role="alert">
            {en
              ? "Couldn't verify both ranges at this position. Retry or reload the archive."
              : "无法核实同节点的双方范围。请重试或重新打开档案。"}
          </p>
        )}
      </div>
      <button
        type="button"
        disabled={busy || !live}
        aria-busy={busy}
        onClick={() => void copy()}
      >
        {busy
          ? en
            ? "Reading both seats…"
            : "正在读取双方…"
          : en
            ? "New study from ranges"
            : "用双方范围新建研究"}
      </button>
    </div>
  );
}
