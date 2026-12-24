import { aiUi } from "../../i18n/ai-messages";
import type { PromptSuggestion } from "./prompt-suggestions";
import "./prompt-suggestions.css";

export function PromptSuggestions({
  items,
  mode,
  fill,
  dismiss,
}: {
  items: PromptSuggestion[];
  mode: "starter" | "followup" | "prefix";
  fill: (prompt: string) => void;
  dismiss: () => void;
}) {
  if (!items.length) return null;
  return (
    <section
      className="rl-prompt-suggestions"
      data-suggestions={mode}
      aria-label={aiUi("建议问题")}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.nativeEvent.isComposing) {
          e.preventDefault();
          e.stopPropagation();
          dismiss();
        }
      }}
    >
      <div className="rl-prompt-suggestion-heading">
        <span>
          {mode === "prefix"
            ? aiUi("可选补全")
            : mode === "starter"
              ? aiUi("可以这样问")
              : aiUi("继续研究")}
        </span>
        <button
          className="rl-prompt-dismiss"
          type="button"
          aria-label={aiUi("隐藏本轮建议")}
          title={aiUi("隐藏本轮建议")}
          onClick={dismiss}
        >
          <svg
            width="12"
            height="12"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="m4 4 8 8m0-8-8 8" />
          </svg>
        </button>
      </div>
      <div className="rl-prompt-suggestion-choices">
        {items.map((p) => (
          <button
            type="button"
            key={p.id}
            title={p.prompt}
            onClick={() => fill(p.prompt)}
          >
            {p.label}
          </button>
        ))}
      </div>
    </section>
  );
}
