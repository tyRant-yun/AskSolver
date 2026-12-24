import { aiUi } from "../../i18n/ai-messages";
import { useState, useRef, useEffect, Fragment } from "react";
import { Card } from "../../shared/ui";
import {
  cardSelection,
  type CardSelection,
} from "../../../contracts/research-agent";

const getSuitNames = () => ({
  s: aiUi("黑桃"),
  h: aiUi("红桃"),
  d: aiUi("方块"),
  c: aiUi("梅花"),
});
const glyphs: Record<string, string> = {
  "♠": "s",
  "♥": "h",
  "♦": "d",
  "♣": "c",
};
const cardCodes =
  /(?<![A-Za-z0-9_])((?:(?:[AKQJT2-9]|10)[shdc♠♥♦♣]\uFE0F?){1,5})(?![A-Za-z0-9_])/g;
export function decodeCards(text: string) {
  return [...text.matchAll(/(10|[AKQJT2-9])([shdc♠♥♦♣])/g)].map(
    ([, r, s]) => (r === "10" ? "T" : r) + (glyphs[s] ?? s),
  );
}
export function CardText({ text }: { text: string }) {
  return (
    <>
      {text.split(cardCodes).map((part, i) =>
        i % 2 ? (
          <span className="rl-card-seq" key={i}>
            {decodeCards(part).map((card, j) => (
              <Card key={j} small card={card} />
            ))}
          </span>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </>
  );
}
export function describeSelection(v: CardSelection) {
  return [
    v.board?.join(""),
    v.combo && (v.seat === 0 ? "OOP " : "IP ") + v.combo,
  ]
    .filter(Boolean)
    .join(" · ");
}
const getPositions = () => [
  aiUi("手牌 1"),
  aiUi("手牌 2"),
  aiUi("翻牌 1"),
  aiUi("翻牌 2"),
  aiUi("翻牌 3"),
  aiUi("转牌"),
  aiUi("河牌"),
];
const getDeck = () =>
  Object.entries(getSuitNames()).flatMap(([s, name]) =>
    [..."AKQJT98765432"].map((rank) => ({
      card: rank + s,
      name: name + (rank === "T" ? "10" : rank),
    })),
  );
const slots = (s?: CardSelection) =>
  Array.from({ length: 7 }, (_, i) =>
    i < 2
      ? (s?.combo?.slice(i * 2, i * 2 + 2) ?? "")
      : (s?.board?.[i - 2] ?? ""),
  );
export function CardPicker({
  selected,
  current,
  apply,
  close,
}: {
  selected?: CardSelection;
  current?: CardSelection;
  apply: (s: CardSelection) => void;
  close: () => void;
}) {
  const positions = getPositions(),
    deck = getDeck();
  const base = selected ?? current;
  const [cards, set] = useState(() => slots(base));
  const [seat, choose] = useState<0 | 1>(base?.seat ?? 1);
  const [at, index] = useState(0);
  const [error, warn] = useState("");
  const [raw, type] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  function paste() {
    const value = raw
      .trim()
      .toUpperCase()
      .replace(/[\s,，/·]+/g, "")
      .replace(/[SHDC]/g, (s) => s.toLowerCase());
    const list = decodeCards(value);
    if (
      !/^(?:(?:[AKQJT2-9]|10)[shdc♠♥♦♣]\uFE0F?)+$/.test(value) ||
      !list.length ||
      at + list.length > 7
    ) {
      warn(aiUi("请从目标位置输入牌码，例如 9d8c 或 Js7s5c。"));
      return;
    }
    const next = cards.slice();
    next.splice(at, list.length, ...list);
    if (next.filter(Boolean).length !== new Set(next.filter(Boolean)).size) {
      warn(aiUi("同一张牌不能重复使用。"));
      return;
    }
    set(next);
    index(Math.min(6, at + list.length));
    type("");
    warn("");
  }
  function submit() {
    const combo = cards.slice(0, 2).join(""),
      board = cards.slice(2).filter(Boolean);
    if (
      cards.slice(2, 2 + board.length).includes("") ||
      (board.length && board.length < 3)
    ) {
      warn(aiUi("请按翻牌、转牌、河牌顺序填写公共牌。"));
      return;
    }
    const result = cardSelection.safeParse({
      seat,
      combo: combo || undefined,
      board: board.length ? board : undefined,
    });
    if (!result.success) {
      warn(aiUi("请选择两张手牌或至少三张公共牌，检查是否重牌。"));
      return;
    }
    apply(result.data);
  }
  return (
    <dialog
      ref={dialog}
      aria-label={aiUi("牌码输入器")}
      className="rl-picker"
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="rl-tutor-row">
        <strong>{aiUi("选择本轮用牌")}</strong>
        <button onClick={close}>{aiUi("取消")}</button>
      </div>
      <div className="rl-tutor-row">
        <div>
          {([0, 1] as const).map((s) => (
            <button key={s} aria-pressed={s === seat} onClick={() => choose(s)}>
              {s === 0 ? "OOP" : "IP"}
            </button>
          ))}
        </div>
        <button
          disabled={!current}
          onClick={() => {
            set(slots(current));
            choose(current?.seat ?? seat);
            index(0);
            warn("");
            type("");
          }}
        >
          {aiUi("带入当前视图")}
        </button>
        <button
          onClick={() => {
            set(slots());
            index(0);
            warn("");
            type("");
          }}
        >
          {aiUi("清空")}
        </button>
      </div>
      <div className="rl-slots">
        {cards.map((card, i) => (
          <button
            key={i}
            aria-pressed={at === i}
            aria-label={positions[i] + " " + card}
            onClick={() => index(i)}
          >
            {card ? <Card small card={card} /> : <span>＋</span>}
            <small>{positions[i]}</small>
          </button>
        ))}
      </div>
      <div className="rl-tutor-row">
        <span className="rl-tutor-muted">
          {aiUi("正在选择")} {positions[at]}
        </span>
        <button
          disabled={!cards[at]}
          onClick={() => {
            set(cards.map((c, i) => (i === at ? "" : c)));
            warn("");
          }}
        >
          {aiUi("移除这张")}
        </button>
      </div>
      <div className="rl-deck">
        {deck.map(({ card, name }) => (
          <button
            key={card}
            aria-label={aiUi("选择") + name}
            disabled={cards.some((c, i) => c === card && i !== at)}
            aria-pressed={cards[at] === card}
            onClick={() => {
              const next = cards.slice();
              next[at] = card;
              set(next);
              index(Math.min(6, at + 1));
              warn("");
            }}
          >
            <Card small card={card} />
          </button>
        ))}
      </div>
      <div className="rl-tutor-row">
        <input
          aria-label={aiUi("输入牌码")}
          value={raw}
          placeholder={aiUi("从选中位置填入，如 9d8c")}
          onChange={(e) => type(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) paste();
          }}
        />
        <button disabled={!raw.trim()} onClick={paste}>
          {aiUi("填入")}
        </button>
      </div>
      {error && <div role="alert">{error}</div>}
      <div className="rl-tutor-row">
        <span className="rl-tutor-muted">
          {aiUi("仅用于本轮提问，不改变工作台")}
        </span>
        <button
          className="rl-tutor-primary"
          disabled={!!raw.trim()}
          onClick={submit}
        >
          {aiUi("带入问题")}
        </button>
      </div>
    </dialog>
  );
}
