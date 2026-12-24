import { useProductLocale } from "../../i18n/product-locale";
import { createElement, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import s from "./WorkbenchGuide.module.css";

type Topic = "start" | "ranges" | "positions" | "gpu";

const blocks = new Set(["h2", "p", "ol", "ul", "li", "strong", "code"]);

// Read the packaged guide without navigation or interpretation of its HTML.
// Only the small guide vocabulary and its one known download are rendered.
function render(node: Node, index: number): ReactNode {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent;
  if (!(node instanceof Element)) return null;
  const tag = node.tagName.toLowerCase();
  if (
    tag === "a" &&
    node.getAttribute("href") === "/quick-start/basic-ranges.txt"
  )
    return (
      <a key={index} href="/quick-start/basic-ranges.txt" download>
        {node.textContent}
      </a>
    );
  if (!blocks.has(tag)) return null;
  return createElement(
    tag,
    { key: index },
    Array.from(node.childNodes).map(render),
  );
}

export function WorkbenchGuide({
  topic = "start",
  label,
}: {
  topic?: Topic;
  label?: string;
}) {
  const { locale } = useProductLocale();
  const en = locale === "en";
  const dialog = useRef<HTMLDialogElement>(null);
  const [content, setContent] = useState<{locale: string; blocks: ReactNode}>();
  const [failed, setFailed] = useState(false);
  async function open() {
    dialog.current?.showModal();
    if (content?.locale === locale) return;
    setFailed(false);
    try {
      const response = await fetch(en ? "/quick-start/en.html" : "/quick-start/index.html");
      if (!response.ok) throw Error("guide unavailable");
      const doc = new DOMParser().parseFromString(
        await response.text(),
        "text/html",
      );
      const sections = Array.from(doc.querySelectorAll("main > section"));
      const first = sections.find((section) => section.id === topic);
      if (!first) throw Error("guide section unavailable");
      setContent({locale, blocks:
        [first, ...sections.filter((section) => section !== first)].map(
          (section) => (
            <section key={section.id}>
              {Array.from(section.childNodes).map(render)}
            </section>
          ),
        ),
      });
    } catch {
      setFailed(true);
    }
  }
  return (
    <>
      <button type="button" className={s.trigger} onClick={() => void open()}>
        {label ?? (en ? "Guide" : "使用指南")}
      </button>
      {createPortal(
        <dialog
          ref={dialog}
          className={s.guide}
          aria-label={en ? "AskSolver guide" : "AskSolver 使用指南"}
          onCancel={(event) => {
            event.stopPropagation();
            event.preventDefault();
            dialog.current?.close();
          }}
        >
          <header>
            <strong>{en ? "Guide" : "使用指南"}</strong>
            <button type="button" onClick={() => dialog.current?.close()}>
              {en ? "Close guide" : "关闭指南"}
            </button>
          </header>
          {(content?.locale === locale ? content.blocks : undefined) ?? (
            <p role="status">
              {en ? (failed ? "Guide unavailable." : "Loading guide…") : (failed ? "使用指南暂不可用。" : "正在读取指南…")}
            </p>
          )}
        </dialog>,
        document.body,
      )}
    </>
  );
}
