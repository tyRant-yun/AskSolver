import { comboKey } from "../../../../src/modules/analysis/workbench-data.ts";
import type { Observation } from "./report.ts";
import { cardWords, pair, physical, suitName } from "./targets.ts";

// Derive public referents entirely from generated observations. No prior
// transcript or player input can introduce a hand that was not inspected.
const combo = /(?<![a-zA-Z0-9])(?:[2-9TJQKA][cdhs]){2}(?![a-zA-Z0-9])/g;
const single = /(?<![a-zA-Z0-9])[2-9TJQKA][cdhs](?![a-zA-Z0-9])/g;
const suits: Record<string, string> = { h: "红桃", d: "方块", s: "黑桃", c: "梅花" };

export function explanationScope(rows: Observation[], board: readonly string[] = []) {
  const evidence = rows.map((r) => r.text).join(" ");
  const hands = [...new Set((evidence.match(combo) ?? []).filter(physical).map(comboKey))];
  const cards = new Set([...hands.flatMap(pair), ...board, ...(evidence.match(single) ?? [])]);
  const unique = hands.map((h) => pair(h).filter((c) => !hands.some((k) => k !== h && pair(k).includes(c))));
  const distinguishing = new Set(unique.flat().map((c) => c[1]));
  const change = hands.length === 2 && unique.every((a) => a.length === 1);
  const paired = rows.some((r) => r.kind === "paired-policy");
  const comparison = rows.some((r) => r.kind === "physical");
  const labels = hands.map((hand, i) => ({
    hand,
    cards: pair(hand).map((c) => suits[c[1]] + c[0]),
    ...(change ? { distinct: unique[i][0] } : {}),
  }));
  const notes = [];
  if (paired)
    notes.push(
      "paired-policy 已给出两个动作的比较方向。正文只讲牌力、听牌、赔率或权重的含义，不自行复述哪手更常下注。权益高不推出下注更频繁。",
    );
  if (change)
    notes.push(
      "换花色的两手只能按 distinct 标识的牌区分。共同持有的牌不能用来命名其中一手。优先称原手和换过花色的那手。",
    );
  if (comparison)
    notes.push(
      "两席分别对抗各自的相容范围。不要从同牌面推断权益相同，或从当前位置猜测收益差的原因。范围占比是比值，分子分母的具体变化只由宿主依据权重表说明。",
    );
  if (rows.some((r) => r.kind === "quality"))
    notes.push("发现局部动作收益与存档频率不一致。没有证据解释求解目标、误差成因或全局最优行动。");
  if (rows.some((r) => r.kind === "blockers"))
    notes.push("用可发牌数和双方手牌占用解释差异。发牌后的下注选择无法改变已发出的牌。");
  function valid(s: string) {
    if (!s) return true;
    const raw = cardWords(s.replace(/皇后/g, "Q").replace(/国王/g, "K").replace(/杰克/g, "J"));
    if ((raw.match(combo) ?? []).some((v) => !hands.includes(comboKey(v)))) return false;
    if ((raw.match(single) ?? []).some((v) => !cards.has(v))) return false;
    if (change) {
      for (const [suit, label] of suitName(s)) {
        if (
          /^(?:的)?(?:那|这|那一|这一)?(?:手|副|组|种|张|套|一手|版本|组合|的牌)/u.test(label) &&
          !distinguishing.has(suit)
        )
          return false;
      }
    }
    if (
      paired &&
      /(?:更常|更频繁|更少|更高频|更低频|更多地)(?:选择|地)?(?:下注|跟注|弃牌|过牌)|(?:下注|跟注|弃牌|过牌)(?:的)?频率(?:更高|更低)/u.test(
        s,
      )
    )
      return false;
    if (comparison) {
      // The model may define the denominator, but a compact percentage
      // alone never authorizes a claim that either weight moved or stayed.
      if (
        /(?:分母|分子|总权重|总相容权重|相容总权重).{0,12}(?:变|不同|一样|相同|增|减|升|降|持平|更大|更小|更高|更低)|(?:变化|改变|不同|相同|减小|增加)(?:的)?(?:是|在于).{0,4}(?:分母|分子|总权重)/u.test(
          s,
        )
      )
        return false;
      // The opponent distribution changes identity when the seat changes.
      // Equal observed EQs only establish equality at these two queries.
      if (
        /(?:权益|胜算).{0,9}(?:只取决于|只看|仅受).{0,20}(?:所以|因此|因而|必然|故).{0,6}(?:相同|相等|不变|一样)/u.test(
          s,
        )
      )
        return false;
      if (
        /(?:公共牌|相同的牌|这副牌|牌面|同一手|同样的牌).{0,20}(?:所以|因此|故|因而|就会|自然|意味着|保证).{0,12}(?:胜算|权益).{0,6}(?:相同|相等|一样|不变)/u.test(
          s,
        )
      )
        return false;
      if (
        /(?:受限|只能过牌|只有过牌|没有下注|可选动作很少).{0,16}(?:所以|因此|因而|导致|造成|使得|让).{0,12}(?:收益|价值|盈亏|EV)|(?:收益|价值|盈亏|EV).{0,16}(?:因为|由于|源于|来自).{0,20}(?:没有下注|只能过牌|动作受限)/iu.test(
          s,
        )
      )
        return false;
    }
    return true;
  }
  return { labels, notes, valid };
}
