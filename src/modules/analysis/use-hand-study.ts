import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { gameCall } from "../play/client";
import type { HandView } from "../play/domain";
import type { ReviewReport } from "../play/review";
import { callAnalysis, connectAnalysis } from "./client";
import type { ResearchSession } from "./research-context";

export function useHandStudy() {
  const location = useLocation(),
    navigate = useNavigate();
  const params = new URLSearchParams(location.search),
    handId = params.get("hand"),
    sessionId = params.get("session"),
    reportId = params.get("report") ?? undefined;
  const rawDecision = params.get("decision");
  const [hand, setHand] = useState<HandView>(),
    [snapshot, setSnapshot] = useState<HandView>(),
    [report, setReport] = useState<ReviewReport>(),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [loading, setLoading] = useState(false);
  const [decision, setDecision] = useState<number>();
  useEffect(() => {
    if (handId || !sessionId) return;
    let active = true;
    void (async () => {
      const r = (
        await callAnalysis<ResearchSession>(
          await connectAnalysis(),
          "real_research_get",
          { sessionId },
        )
      ).data;
      if (!active) return;
      const next = new URLSearchParams(location.search);
      next.set("hand", r.origin.handId);
      next.set("decision", String(r.origin.decision));
      if (r.origin.reportId) next.set("report", r.origin.reportId);
      navigate(`/solver/real?${next}`, { replace: true });
    })().catch((e) => {
      if (active) setError(String(e));
    });
    return () => {
      active = false;
    };
  }, [handId, sessionId]);
  useEffect(() => {
    if (!handId) return;
    let active = true;
    setLoading(true);
    setError("");
    setReport(undefined);
    setSnapshot(undefined);
    void (async () => {
      const h = await gameCall<HandView>("game_get", { handId });
      if (!active) return;
      setHand(h);
      let r: ReviewReport | undefined;
      if (h.complete)
        try {
          r = await gameCall<ReviewReport>("game_review_report", {
            handId,
            reportId,
            readOnly: true,
          });
          if (active) setReport(r);
        } catch (e) {
          if (active) setNotice(String(e));
        }
      if (!active) return;
      const requested =
        rawDecision !== null && /^\d+$/.test(rawDecision)
          ? Number(rawDecision)
          : undefined;
      const sequence =
        requested !== undefined && h.events[requested]
          ? requested
          : (r?.nodes.find((n) => n.solutionId)?.sequence ??
            h.decisions.find((d) => d.marked)?.sequence ??
            h.decisions[0]?.sequence ??
            (h.events.length ? 0 : undefined));
      setDecision(sequence);
      if (sequence === undefined) return;
      if (h.complete) {
        const before = await gameCall<HandView>("game_review", {
          handId,
          decision: sequence,
        });
        if (active) setSnapshot(before);
      }
      if (!active || sessionId || !r) return;
      // Opening an existing report pins its artifacts, without starting a solve.
      const opened = await gameCall<{ sessionId: string; reportId?: string }>(
        "game_review_open",
        { handId, decision: sequence, reportId: r.reportId },
      );
      if (!active) return;
      const next = new URLSearchParams(location.search);
      next.set("hand", handId);
      next.set("decision", String(sequence));
      next.set("session", opened.sessionId);
      if (opened.reportId) next.set("report", opened.reportId);
      navigate(`/solver/real?${next}`, { replace: true });
    })()
      .catch((e) => {
        if (active) setError(String(e));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [handId, rawDecision, sessionId, reportId]);
  function select(sequence: number, version = reportId, replay = false) {
    const next = new URLSearchParams();
    if (handId) next.set("hand", handId);
    next.set("decision", String(sequence));
    if (version) next.set("report", version);
    if (replay) next.set("replay", "1");
    navigate(`/solver/real?${next}`);
  }
  return {
    handId,
    sessionId,
    hand,
    snapshot,
    report,
    decision,
    loading,
    error,
    notice,
    select,
  };
}
export type HandStudyState = ReturnType<typeof useHandStudy>;
