const boardKey = (cards: string[]) => [...cards].sort().join("");
export function inspectFlopBatchInput(text: string, cap = 4) {
  const lines = text
    .trim()
    .split(/[;；\r\n]+/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (!lines.length || lines.length > cap)
    throw Error("请输入 1–" + cap + " 个翻牌；每行三张牌。");
  const seen = new Set<string>();
  return lines.map((line, index) => {
    const cards = line
      .split(/[\s,，]+/)
      .map(
        (card) =>
          (card[0]?.toUpperCase() ?? "") +
          (card[1]?.toLowerCase() ?? "") +
          card.slice(2),
      );
    if (
      cards.length !== 3 ||
      new Set(cards).size !== 3 ||
      cards.some((card) => !/^[2-9TJQKA][cdhs]$/.test(card))
    )
      throw Error("第 " + (index + 1) + " 行不是三个不同的有效牌码。");
    const identity = boardKey(cards);
    if (seen.has(identity))
      throw Error("第 " + (index + 1) + " 行与前面的牌面重复。");
    seen.add(identity);
    return cards;
  });
}
