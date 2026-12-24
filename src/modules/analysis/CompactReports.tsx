import { studyText } from "../../i18n/study-copy";
import { useEffect, useState } from "react";
import type { TurnPath } from "../../../contracts/solver/turn";
import { ChanceReport } from "./ChanceReport";
import { usePresentationResult, type Presentation } from "./presentation";
import { usePublishFocus, type Focus } from "./research-focus";
import type { ChanceReportRow, ChanceReportView } from "./chance-report";

type Deal = {
  card: string;
  probability: number | null;
  ev: (number | null)[];
  eq: (number | null)[];
  actions: string[];
  frequencies: (number | null)[] | null;
};

function useChanceReport(id: string, path: string) {
  const [response, setResponse] = useState<{
    id: string;
    path: string;
    value?: { cards: Deal[] };
    error?: string;
  }>();
  useEffect(() => {
    const abort = new AbortController();
    const query = new URLSearchParams({
      profile: "solutions",
      board: id,
      path,
      report: "chance",
    });
    void fetch("/api/analysis/offline-turn?" + query, {
      signal: abort.signal,
      cache: "no-store",
    })
      .then(async (response) => {
        if (!response.ok) throw Error(studyText("cannotLoadTheDealReportForThisNode"));
        const value = await response.json();
        if (
          value.key !== id ||
          value.path !== path ||
          value.seat !== null ||
          value.combo !== null ||
          !Array.isArray(value.cards)
        )
          throw Error(studyText("theReportDoesNotMatchThisNodeReload"));
        if (!abort.signal.aborted) setResponse({ id, path, value });
      })
      .catch((error) => {
        if (!abort.signal.aborted)
          setResponse({
            id,
            path,
            error: error instanceof Error ? error.message : studyText("couldNotLoadReport"),
          });
      });
    return () => abort.abort();
  }, [id, path]);
  return response?.id === id && response.path === path ? response : undefined;
}

function chartAction(action: string) {
  const [verb, amount] = action.split(":");
  const known = {
    check: "Check",
    fold: "Fold",
    call: "Call",
    "bet-to": "Bet",
    "raise-to": "Raise",
  }[verb];
  return known ? (amount ? known + "(" + amount + ")" : known) : action;
}

export function CompactChanceReport({
  presentation,
  position,
  id,
  path,
  steps,
  deal,
  onClose,
}: {
  id: string;
  path: string;
  steps: TurnPath;
  deal: (card: string) => void;
  onClose: () => void;
  presentation?: Presentation;
  position?: Pick<Focus, "studyId" | "path" | "seat">;
}) {
  const response = useChanceReport(id, path);
  usePublishFocus(
    position && response?.value?.cards.length
      ? { ...position, panel: "report" }
      : null,
  );
  usePresentationResult(
    presentation,
    response ? !!response.value?.cards.length : undefined,
  );
  const [view, setView] = useState<ChanceReportView>({
    path: steps,
    labels: [],
    sort: "card",
    descending: false,
  });
  if (!response?.value?.cards)
    return (
      <div className="hu-empty" role={response?.error ? "alert" : "status"}>
        {response?.error || studyText("readingRunoutReport")}
      </div>
    );
  const rows: ChanceReportRow[] = response.value.cards.map((card) => ({
    card: card.card,
    probability: card.probability,
    status:
      card.probability === null
        ? "发牌概率未知"
        : card.probability === 0
          ? "零发牌概率"
          : "已查询",
    ev0: card.ev[0] ?? null,
    ev1: card.ev[1] ?? null,
    eq0: card.eq[0] ?? null,
    eq1: card.eq[1] ?? null,
    actions: card.actions.map((action, index) => ({
      action: chartAction(action),
      frequency: card.frequencies?.[index] ?? null,
    })),
  }));
  return (
    <ChanceReport
      fixed={{ identity: id, rows }}
      view={view}
      initialMode="chart"
      showOrigin={false}
      onView={(next) => (next ? setView(next) : onClose())}
      onNavigate={(next) => {
        const last = next.at(-1);
        if (last?.kind === "deal") deal(last.card);
      }}
    />
  );
}
