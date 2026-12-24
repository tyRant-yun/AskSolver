import { getProductLocale } from "../../i18n/product-locale";
import { aiUi } from "../../i18n/ai-messages";
import { useState } from "react";

const excluded =
  "button, input, textarea, select, svg, [hidden], [aria-hidden='true']";

// Read only the already-rendered answer/evidence DOM. Never export raw model
// messages, tool payloads, hidden attributes, or an entire conversation.
function nodeText(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
  if (!(node instanceof HTMLElement) || node.matches(excluded)) return "";
  if (node.classList.contains("rl-card-seq"))
    return [...node.children].map(nodeText).filter(Boolean).join(" ");
  if (node.tagName === "BR") return "\n";
  if (node.tagName === "PRE") return "\n\n" + node.textContent + "\n\n";
  if (node.tagName === "HR") return "\n---\n";
  if (node.tagName === "TABLE" || node.getAttribute("role") === "table")
    return "\n\n" + tableText(node) + "\n\n";
  if (node.matches("ul, ol")) {
    const start = node instanceof HTMLOListElement ? node.start : 1;
    const items = [...node.children].filter((el) => el.tagName === "LI");
    return (
      "\n\n" +
      items
        .map(
          (el, i) =>
            (node.tagName === "OL" ? start + i + ". " : "- ") +
            [...el.childNodes]
              .map(nodeText)
              .join("")
              .trim()
              .replace(/\n+/g, "\n  "),
        )
        .join("\n") +
      "\n\n"
    );
  }
  const text = [...node.childNodes].map(nodeText).join("");
  return node.matches("p, blockquote, [role='heading'], div")
    ? "\n\n" + text + "\n\n"
    : text;
}

function inline(node: Node) {
  return nodeText(node).replace(/\s+/g, " ").trim();
}
function tableText(table: HTMLElement) {
  return [...table.querySelectorAll("tr, [role='row']")]
    .map((row) =>
      [...row.children]
        .filter((cell) =>
          cell.matches("th, td, [role='cell'], [role='columnheader']"),
        )
        .map((cell) =>
          [...cell.childNodes].map(inline).filter(Boolean).join(" "),
        )
        .join("\t"),
    )
    .join("\n");
}
export function answerCopyText(root: HTMLElement | null) {
  if (!root) return "";
  return [...root.querySelectorAll<HTMLElement>("[data-copy-prose]")]
    .map((el) =>
      nodeText(el)
        .trim()
        .replace(/\n{3,}/g, "\n\n"),
    )
    .filter(Boolean)
    .join("\n\n");
}
export function evidenceCopyText(root: HTMLElement | null) {
  if (!root) return "";
  return [...root.querySelectorAll<HTMLElement>("[data-copy-evidence]")]
    .filter((el) => el.closest("[data-copy-scope]") === root)
    .map((el) => {
      if (el.getAttribute("role") === "table") return tableText(el);
      return [...el.childNodes].map(inline).filter(Boolean).join(" ");
    })
    .filter(Boolean)
    .join("\n");
}
export function AgentCopy({
  label,
  read,
}: {
  label: "回答" | "数据";
  read: () => string;
}) {
  const joiner = getProductLocale() === "en" ? " " : "";
  const [status, setStatus] = useState<
    "idle" | "working" | "copied" | "failed"
  >("idle");
  async function copy() {
    setStatus("working");
    try {
      const text = read();
      if (!text || !navigator.clipboard?.writeText) throw Error("clipboard");
      await navigator.clipboard.writeText(text);
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
  }
  return (
    <span className="rl-agent-copy">
      <button
        type="button"
        className="rl-agent-copy-button"
        aria-label={[aiUi("复制"), aiUi(label)].join(joiner)}
        title={[aiUi("复制当前"), aiUi(label), aiUi("为纯文本")].join(joiner)}
        disabled={status === "working"}
        onClick={() => void copy()}
      >
        <svg
          width="13"
          height="13"
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.45"
          aria-hidden="true"
        >
          {status === "copied" ? (
            <path d="m4 10 4 4 8-8" />
          ) : (
            <>
              <rect x="7" y="6" width="10" height="11" rx="2" />
              <path d="M13 6V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2" />
            </>
          )}
        </svg>
        {status === "copied"
          ? [aiUi("已复制"), aiUi(label)].join(joiner)
          : [aiUi("复制"), aiUi(label)].join(joiner)}
      </button>
      <span
        role="status"
        className="rl-agent-copy-status"
        data-inline={status === "failed"}
      >
        {status === "copied"
          ? [aiUi("已复制"), aiUi(label)].join(joiner)
          : status === "failed"
            ? aiUi("复制失败，请选中文字手动复制。")
            : ""}
      </span>
    </span>
  );
}
