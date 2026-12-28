import { useProductLocale } from "../../i18n/product-locale";
import { aiUi } from "../../i18n/ai-messages";
import { CardText } from "./AgentCards";
import { sameFocus } from "./agent-recovery";
import type { Focus } from "./research-focus";

// A history pointer grants nothing. Always follow the explicit, revalidated
// locate path, and never guess a different target if the source disappeared.
export function TurnOrigin({
  original,
  focus,
  disabled,
  reopen,
}: {
  original?: Focus | null;
  focus: Focus | null;
  disabled: boolean;
  reopen?: (target: Focus) => void;
}) {
  const en = useProductLocale().locale === "en";
  if (!original || sameFocus(original, focus)) return null;
  const panels: Record<string, string> = {
    strategy: aiUi("策略"),
    ev: aiUi("EV 构成"),
    ranges: aiUi("详情"),
    composition: aiUi("策略分组"),
    lineage: aiUi("行动线到达率"),
    report: aiUi("公共牌报告"),
  };
  const hand = original.combo ? undefined : original.hand;
  const supported =
    Object.hasOwn(panels, original.panel) && (!hand || ["strategy", "lineage"].includes(original.panel));
  return (
    <div className="rl-tutor-muted" data-original-view>
      {en ? "Original view" : "原位置"} · {original.studyId.slice(0, 8)} ·{" "}
      {original.seat === 0 ? "OOP" : "IP"} ·{" "}
      {Object.hasOwn(panels, original.panel) ? panels[original.panel] : original.panel}{" "}
      <CardText text={(original.path.join(" / ") || aiUi("根节点")) + " " + (original.combo ?? hand ?? "")} />
      {reopen && supported && (
        <button type="button" disabled={disabled} onClick={() => reopen({ ...original, hand })}>
          {en ? "Reopen original view" : "回看原位置"}
        </button>
      )}
    </div>
  );
}
