import { aiUi } from "../../i18n/ai-messages";
import { Fragment, memo, type ReactNode } from "react";
import { Marked, type MarkedToken, type Token, type Tokens } from "marked";
import { CardText } from "./AgentCards";
import type { ResearchTrace } from "../../../contracts/research-agent";
import "./agent-answer.css";

// Keep simple pot-odds arithmetic readable without interpreting arbitrary
// TeX, HTML or links. Markdown owns code spans and fences.
function potFormula(src: string) {
  const match = /^(?:\\\[([\s\S]{1,600}?)\\\]|\\\((.{1,600}?)\\\)|\$\$([\s\S]{1,600}?)\$\$)/.exec(src);
  if (!match) return;
  const body = match[1] ?? match[2] ?? match[3];
  if (!/\d/.test(body)) return;
  const operators: Record<string,string> = {
    times:"×", cdot:"×", div:"÷", approx:"≈", geq:"≥", leq:"≤", pm:"±",
  };
  const text = body
    .replace(/^\s*\\begin\{aligned\}([\s\S]*?)\\end\{aligned\}\s*$/,(_,rows:string)=>
      rows.replace(/\\\\/g," ").replace(/&(?==)/g,""))
    .replace(/\\(?:text|mathrm|mathbf|operatorname|boxed)\{([^{}]+)\}/g,"$1")
    .replace(/\\(?:d?frac)\{([^{}]+)\}\{([^{}]+)\}/g,"($1) ÷ ($2)")
    .replace(/\\(times|cdot|div|approx|geq|leq|pm)(?![a-z])/gi,(_,op:string)=>" "+operators[op.toLowerCase()]+" ")
    .replace(/\\%/g,"%").replace(/\\[,; ]/g," ").replace(/\s+/g," ").trim();
  if (/[\\{}\x00-\x1f]/.test(text)) return;
  return { type:"escape", raw:match[0], text };
}

// CommonMark requires a boundary after closing punctuation. Chinese prose
// frequently has none, as in "**范围：**先看价值牌".
const markdown = new Marked({
  gfm: true,
  breaks: true,
  extensions: [
    { name:"potFormula", level:"inline", tokenizer:potFormula },
    {
      name: "cjkStrong",
      level: "inline",
      tokenizer(src) {
        const found =
          /^\*\*([^\n*]*[\p{P}\p{S}]\uFE0F?)\*\*(?=[\p{Script=Han}A-Za-z0-9])/u.exec(
            src,
          );
        if (found)
          return {
            type: "strong",
            raw: found[0],
            text: found[1],
            tokens: this.lexer.inlineTokens(found[1]),
          };
      },
    },
  ],
});

// Model text is untrusted. Only render these React elements, never model HTML,
// navigation targets or remote media. Fenced code is kept verbatim.
function render(tokens: Token[], depth = 0): ReactNode {
  if (depth > 24) throw new Error("Deeply nested answer");
  const children = (items: Token[]) => render(items, depth + 1);
  function cell(c: Tokens.TableCell, i: number) {
    const Cell = c.header ? "th" : "td";
    return (
      <Cell key={i} style={{ textAlign: c.align ?? "left" }}>
        {children(c.tokens)}
      </Cell>
    );
  }
  function item(t: MarkedToken): ReactNode {
    switch (t.type) {
      case "space":
        return null;
      case "br":
        return <br />;
      case "hr":
        return <hr />;
      case "text":
        return t.tokens ? children(t.tokens) : <CardText text={t.text} />;
      case "escape":
        return t.text;
      case "paragraph":
        return <p>{children(t.tokens)}</p>;
      case "heading":
        return (
          <div
            role="heading"
            aria-level={t.depth}
            data-answer-top-level={depth === 0 || undefined}
          >
            {children(t.tokens)}
          </div>
        );
      case "em":
        return <em>{children(t.tokens)}</em>;
      case "strong":
        return <strong>{children(t.tokens)}</strong>;
      case "del":
        return <del>{children(t.tokens)}</del>;
      case "codespan":
        return (
          <code>
            <CardText text={t.text} />
          </code>
        );
      case "code":
        return (
          <pre tabIndex={0}>
            <code>{t.text}</code>
          </pre>
        );
      case "blockquote":
        return <blockquote>{children(t.tokens)}</blockquote>;
      case "list":
        return t.ordered ? (
          <ol start={t.start === "" ? 1 : t.start}>{children(t.items)}</ol>
        ) : (
          <ul>{children(t.items)}</ul>
        );
      case "list_item":
        return <li>{children(t.tokens)}</li>;
      case "checkbox":
        return t.checked ? "☑ " : "☐ ";
      case "table":
        return (
          <div className="rl-answer-table" tabIndex={0}>
            <table>
              <thead>
                <tr>{t.header.map(cell)}</tr>
              </thead>
              <tbody>
                {t.rows.map((row, i) => (
                  <tr key={i}>{row.map(cell)}</tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      case "link":
        return (
          <span>
            {children(t.tokens)}
            {t.text !== t.href && (
              <span className="rl-tutor-muted">（{t.href}）</span>
            )}
          </span>
        );
      case "image":
        return (
          <span>
            {aiUi("〔图片 ·")} {t.text || aiUi("未加载")}〕
          </span>
        );
      case "html":
        return /^<br\s*\/?>$/i.test(t.text.trim()) ? <br /> : t.text;
      case "def":
        return null;
    }
  }
  return tokens.map((token, i) => (
    <Fragment key={i}>{item(token as MarkedToken)}</Fragment>
  ));
}
// Separate only whole Markdown blocks. A short heading and its opening
// paragraph belong together, not an isolated title or a program summary.
// Reference definitions may be used by either half, so keep those intact.
export function splitAnswerLead(text: string): { lead: string; rest: string } {
  try {
    const tokens = markdown.lexer(text);
    if (Object.keys(tokens.links ?? {}).length) return { lead: "", rest: text };
    let i = 0;
    while (tokens[i]?.type === "space") i++;
    if (tokens[i]?.type === "heading") {
      if (tokens[i].raw.length > 120) return { lead: "", rest: text };
      i++;
      while (tokens[i]?.type === "space") i++;
    }
    if (tokens[i]?.type !== "paragraph") return { lead: "", rest: text };
    const raw = tokens
      .slice(0, i + 1)
      .map((t) => t.raw)
      .join("");
    if (raw.length > 320 || !raw.trim()) return { lead: "", rest: text };
    // Marked normalizes CRLF. Find the exact original boundary instead of
    // rewriting line endings or partially splitting inline Markdown.
    let end = 0,
      prefix = "";
    while (end < text.length && prefix.length < raw.length) {
      if (text.slice(end, end + 2) === "\r\n") {
        prefix += "\n";
        end += 2;
      } else {
        prefix += text[end++];
      }
    }
    if (prefix === raw && text.slice(end).trim())
      return { lead: text.slice(0, end), rest: text.slice(end) };
  } catch {
    /* Entire response is rendered by the existing safe fallback. */
  }
  return { lead: "", rest: text };
}

// Evidence should support a complete thought rather than interrupt a section.
// With an explicit opening heading, keep its whole section before the first
// selected figure. Keep a compact explanation together, including its takeaway.
// Without a safe block boundary, let the full answer precede the figure.
export function splitAnswerForPresentation(text: string, inlineEvidence = false): {
  lead: string;
  rest: string;
} {
  const whole = { lead: "", rest: text };
  try {
    const tokens = markdown.lexer(text);
    if (Object.keys(tokens.links ?? {}).length) return whole;
    const first = tokens.findIndex((t) => t.type !== "space");
    if (first < 0) return whole;
    let end = -1;
    if (tokens[first].type === "heading") {
      end = tokens.findIndex((t, i) => i > first && t.type === "heading");
      if (end < 0) return whole;
    } else if (tokens[first].type === "paragraph") {
      end = first + 1;
      let size = tokens[first].raw.length;
      // For a verified primary card, anchor the data after one complete thought.
      // Keep lists, tables, definitions and introductions together as before.
      if (
        inlineEvidence && size <= 220 &&
        /[。！？.!?](?:\*\*)?\s*$/.test(tokens[first].raw) &&
        tokens.filter(t => t.type === "paragraph").length >= 3 &&
        tokens.every(t => t.type === "paragraph" || t.type === "space")
      ) return splitAnswerLead(text);
      for (let i = end; i < tokens.length; i++) {
        size += tokens[i].raw.length;
        if (size > 500) break;
        if (tokens[i].type === "space") continue;
        if (!["paragraph", "list", "blockquote", "table"].includes(tokens[i].type)) break;
        end = i + 1;
      }
    } else return whole;
    const raw = tokens
      .slice(0, end)
      .map((t) => t.raw)
      .join("");
    // A lead-in and the formula or example it introduces belong together.
    if (/[:：]\s*(?:\*\*)?\s*$/.test(raw)) return whole;
    let i = 0,
      prefix = "";
    while (i < text.length && prefix.length < raw.length) {
      if (text.slice(i, i + 2) === "\r\n") {
        prefix += "\n";
        i += 2;
      } else prefix += text[i++];
    }
    if (prefix === raw && text.slice(i).trim())
      return { lead: text.slice(0, i), rest: text.slice(i) };
  } catch {
    // Fallback preserves all model text.
  }
  return whole;
}

// A navigation aid only: labels are the original top-level headings, not
// synthesized summaries or claims, and the destination remains this answer.
export function answerSections(text: string): string[] {
  if (text.length < 600) return [];
  try {
    return markdown
      .lexer(text)
      .flatMap((t) =>
        t.type === "heading" ? [(t as Tokens.Heading).text] : [],
      )
      .slice(0, 8);
  } catch {
    return [];
  }
}

// The runtime appends a versioned teaching footer. Move only that exact
// trailing shape, and only when every reference belongs to this turn.
// Arbitrary model prose, unknown/source-mismatch text, and old untraced
// notebooks stay where they were.
export function splitTeachingFooter(text: string, trace?: ResearchTrace) {
  // The paragraph delimiter is part of the runtime suffix in both locales.
  const zh = "\n\n本机教学参考（非本档求解实测）：";
  const en = "\n\nLocal teaching references (separate from this study’s solver results) · ";
  const marker = text.lastIndexOf(en) > text.lastIndexOf(zh) ? en : zh;
  const index = text.lastIndexOf(marker);
  const whole = { prose: text, footer: "" };
  if (!trace || index < 0) return whole;
  const footer = text.slice(index);
  if (footer.slice(marker.length).includes("\n")) return whole;
  const refs = new Set(
    trace.events.flatMap((e) =>
      e.status === "ok"
        ? (e.knowledgeRefs ?? []).map((r) => r.id + "@" + r.catalogVersion)
        : [],
    ),
  );
  const found =
    footer.match(/[a-z][a-z0-9-]{0,63}@asksolver-theory\/\d+/g) ?? [];
  if (
    !found.length ||
    found.length !== new Set(found).size ||
    found.some((id) => !refs.has(id)) ||
    found.length !== refs.size
  )
    return whole;
  return { prose: text.slice(0, index), footer };
}

export const Answer = memo(function Answer({ text }: { text: string }) {
  try {
    const tokens = markdown.lexer(text);
    return <div className="rl-answer-body">{render(tokens)}</div>;
  } catch {
    return <CardText text={text} />;
  }
});
