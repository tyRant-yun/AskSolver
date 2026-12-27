import { useProductLocale } from "../../i18n/product-locale";
import { createElement, useState, type ReactNode } from "react";
import { DialogPage } from "../../shared/DialogPage";
import s from "./WorkbenchGuide.module.css";

type Topic = "start" | "ranges" | "positions" | "gpu";
const guides = { "zh-CN": "/quick-start/index.html", en: "/quick-start/guide-en.html" } as const;
const rangeFiles = new Set(["/quick-start/basic-ranges.txt", "/quick-start/basic-ranges-en.txt"]);
const blocks = new Set(["h2", "p", "ol", "ul", "li", "strong", "code"]);

// Read the packaged guide without navigation or interpretation of its HTML.
// Only the small guide vocabulary and its one known download are rendered.
function render(node: Node, index: number): ReactNode {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent;
  if (!(node instanceof Element)) return null;
  const tag = node.tagName.toLowerCase();
  if (
    tag === "a" &&
    rangeFiles.has(node.getAttribute("href") ?? "")
  )
    return (
      <a key={index} href={node.getAttribute("href")!} download>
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
  const {locale} = useProductLocale();
  const en = locale === "en";
  const title = en ? "User guide" : "使用指南";
  const labelEN: Record<string,string> = { "座位说明": "Position guide", "范围格式": "Range format", "求解说明": "Solver guide" };
  const [visible, setVisible] = useState(false);
  const [content, setContent] = useState<{ locale: typeof locale; node: ReactNode }>();
  const [failed, setFailed] = useState(false);
  async function open() {
    setVisible(true);
    if (content?.locale === locale) return;
    setFailed(false);
    try {
      const response = await fetch(guides[locale]);
      if (!response.ok) throw Error("guide unavailable");
      const doc = new DOMParser().parseFromString(
        await response.text(),
        "text/html",
      );
      const sections = Array.from(doc.querySelectorAll("main > section"));
      const first = sections.find((section) => section.id === topic);
      if (!first) throw Error("guide section unavailable");
      setContent({locale, node: <>
        <section>{Array.from(first.childNodes).map(render)}</section>
        {sections.filter(section => section !== first).map(section => (
          <details key={section.id}>
            <summary>{section.querySelector("h2")?.textContent}</summary>
            {Array.from(section.children).filter(node => node.tagName !== "H2").map(render)}
          </details>
        ))}
      </>});
    } catch {
      setFailed(true);
    }
  }
  return (
    <>
      <button type="button" className={s.trigger} onClick={() => void open()}>
        {label ? (en ? labelEN[label] ?? label : label) : title}
      </button>
      {visible && (
        <DialogPage className={s.guide} title={"AskSolver " + title} onBack={() => setVisible(false)}>
          <header>
            <strong>{title}</strong>
            <button type="button" onClick={() => setVisible(false)}>
              {en ? "Close guide" : "关闭指南"}
            </button>
          </header>
          {(content?.locale === locale ? content.node : null) ?? (
            <p role="status">
              {failed ? (en ? "The guide is unavailable." : "使用指南暂不可用。") : (en ? "Loading guide…" : "正在读取指南…")}
            </p>
          )}
        </DialogPage>
      )}
    </>
  );
}
