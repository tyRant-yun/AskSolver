import { Fragment, memo, type ReactNode } from "react";
import { Marked, type MarkedToken, type Token, type Tokens } from "marked";
import { CardText } from "./AgentCards";
import "./agent-answer.css";

// CommonMark requires a boundary after closing punctuation. Chinese prose
// frequently has none, as in "**范围：**先看价值牌".
const markdown = new Marked({
  gfm: true,
  breaks: true,
  extensions: [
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
          <div role="heading" aria-level={t.depth}>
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
        return <span>〔图片 · {t.text || "未加载"}〕</span>;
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
// Keep the model's own opening paragraph visible alongside the evidence. Only
// split a short, self-contained paragraph; retain headings/tables/code intact.
export function splitAnswerLead(text: string): { lead: string; rest: string } {
  try {
    const first = markdown.lexer(text)[0];
    if (
      first?.type === "paragraph" &&
      first.raw.length <= 320 &&
      text.startsWith(first.raw) &&
      text.slice(first.raw.length).trim()
    ) {
      return { lead: first.raw, rest: text.slice(first.raw.length) };
    }
  } catch {
    /* Entire response is rendered by the existing safe fallback. */
  }
  return { lead: "", rest: text };
}

export const Answer = memo(function Answer({ text }: { text: string }) {
  try {
    const tokens = markdown.lexer(text);
    return <div className="rl-answer-body">{render(tokens)}</div>;
  } catch {
    return <CardText text={text} />;
  }
});
