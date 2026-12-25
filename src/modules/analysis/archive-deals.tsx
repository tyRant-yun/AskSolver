import { studyText } from "../../i18n/study-copy";
import type { OfflineTurnView } from "../../../contracts/solver/offline-turn-source";
import { Card } from "../../shared/ui";
import { availableDeals, frequency } from "./archive-display";

export function ArchiveDeals({
  view,
  deals,
  route,
}: {
  view: OfflineTurnView | { publicBoard: string[]; source: "resident" };
  deals: ReturnType<typeof availableDeals>;
  route: (index: number) => void;
}) {
  const gpu = "source" in view && view.source === "resident";
  const byCard = new Map(deals.map((d) => [d.card, d]));
  const count = deals.filter((d) => d.allowed).length;
  const river = view.publicBoard.length === 4;
  const reportsProbability =
    gpu || ("nonterminalEv" in view && view.nonterminalEv === "ARCHIVED");
  return (
    <section className="rl-archive-deals" data-surface="board-deals" aria-label={studyText("legalBoardCards")}>
      <h3>
        {river ? studyText("chooseRiverCard") : studyText("chooseTurnCard")} · {count}{studyText("available")}</h3>
      <p>
        {!count
          ? studyText("noDealBranchesAtThisNodeGoBack")
          : reportsProbability
            ? studyText("eachCardShowsItsConditionalDealProbabilityCards")
            : "conditionalStudy" in view && view.conditionalStudy
              ? studyText("chooseARiverCardToInspectItsTrained")
              : river
                ? studyText("thisArchiveEndsOnTheTurnSelectA")
                : studyText("selectTheNextCardFromTheStoredTree")}
      </p>
      <div className="rl-deal-grid" data-suit-rows={gpu || undefined}>
        {[..."shdc"].flatMap((suit) =>
          [..."AKQJT98765432"].map((rank) => {
            const card = rank + suit;
            const deal = byCard.get(card);
            if (!deal) return <span key={card} aria-hidden="true" />;
            const probability = frequency(deal.probability);
            return (
              <button
                key={card}
                type="button"
                disabled={!deal.allowed}
                aria-label={(gpu ? studyText("viewDealBranch") : studyText("chooseBoardCard")) + card}
                title={
                  deal.allowed
                    ? card + studyText("conditionalProbability2") + probability
                    : studyText("zeroDealProbabilityAtThisNode")
                }
                onClick={() => route(deal.index)}
              >
                <Card card={card} small />
                {reportsProbability && <small>{probability}</small>}
              </button>
            );
          }),
        )}
      </div>
    </section>
  );
}
