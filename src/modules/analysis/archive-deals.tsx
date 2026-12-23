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
    <section className="rl-archive-deals" aria-label="合法公共牌">
      <h3>
        {river ? "选择河牌" : "选择转牌"} · {count} 张可选
      </h3>
      <p>
        {!count
          ? "本节点没有可用的发牌分支，请返回上一步。"
          : reportsProbability
            ? "牌下为当前行动线的条件发牌概率。任一方的到达范围越常持有这张牌，越不容易发到。"
            : "conditionalStudy" in view && view.conditionalStudy
              ? "选择河牌，查看已训练的对应策略。"
              : river
                ? "本档只保存到转牌。选择河牌后可查看交接信息。"
                : "从已存树选择下一张公共牌。"}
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
                aria-label={(gpu ? "查看发牌分支 " : "选择公共牌 ") + card}
                title={
                  deal.allowed
                    ? card + " · 条件概率 " + probability
                    : "本节点发牌概率为零"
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
