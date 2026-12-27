import {
  historyRecord,
  type HistoryRecord,
  type HistoryMove,
} from "./history-record.ts";
function must(ok: unknown, msg = "牌谱格式或金额不受支持"): asserts ok {
  if (!ok) throw Error(msg);
}
const number = "[0-9]{1,8}(?:\\.[0-9]{1,4})?";
const cash = "[$€£¥]?(" + number + ")";
const integer = (s: string) => {
  must(new RegExp("^" + number + "$").test(s));
  const [a, b = ""] = s.split(".");
  return Number(a) * 10000 + Number(b.padEnd(4, "0"));
};
function units(bigBlind: string) {
  const d = integer(bigBlind);
  must(d > 0, "大盲必须为正数");
  return (s: string) => {
    const n = integer(s) * 100;
    must(
      Number.isSafeInteger(n) && n % d === 0,
      "金额不能按原大盲精确表示为 0.01 bb",
    );
    return n / d;
  };
}
function cards(s: string): string[] {
  const v = s.replaceAll("10", "T").replace(/\s+/g, "");
  must(/^(?:[2-9TJQKA][cdhs])*$/.test(v), "请按 Ah 7d 的格式填写牌面");
  return v.match(/../g) ?? [];
}
function pair(s: string) {
  const c = cards(s);
  must(c.length === 2, "请输入两张不同底牌");
  return c.join("");
}
export type ManualInput = {
  hero: number;
  heroCards: string;
  opponentCards: string;
  board: string;
  stacks: readonly string[];
  streets: readonly string[];
  winner: string;
  pot: string;
  rake: string;
};
export function manualHand(v: ManualInput): HistoryRecord {
  must(
    v.stacks.length === 2 &&
      v.streets.length === 4 &&
      (v.hero === 1 || v.hero === 0),
  );
  const money = units("1"),
    pot = money(v.pot),
    rake = money(v.rake || "0");
  const known: (string | null)[] = [null, null];
  known[v.hero] = pair(v.heroCards);
  if (v.opponentCards.trim()) known[1 - v.hero] = pair(v.opponentCards);
  const moves: HistoryMove[] = [];
  const board = cards(v.board);
  for (const [street, line] of v.streets.entries()) {
    const before = moves.length;
    let seat = street ? 0 : 1;
    for (const word of line
      .toUpperCase()
      .split(/[\s,，]+/)
      .filter(Boolean)) {
      const kind =
        word === "F" || word === "弃牌"
          ? "fold"
          : word === "C" || word === "跟注"
            ? "call"
            : word === "X" || word === "过牌"
              ? "check"
              : "raise";
      if (kind === "raise")
        must(
          /^\d+(?:\.\d{1,2})?$/.test(word),
          "按行动顺序填写 X、C、F 或本街下注到的总额",
        );
      moves.push({
        seat,
        street,
        kind,
        ...(kind === "raise" ? { toCbb: money(word) } : {}),
      });
      seat = 1 - seat;
    }
    must(
      moves.length === before ||
        moves.at(-1)?.kind === "fold" ||
        (moves.length >= before + 2 && moves.at(-1)?.kind !== "raise"),
      "当街行动没有闭合，请记录到完局",
    );
  }
  must(
    moves.at(-1)?.kind === "fold" || board.length === 5,
    "只接受完局，未弃牌结束需完整五张公共牌",
  );
  const net = pot - rake;
  must(["0", "1", "split"].includes(v.winner), "请选择实际获奖者");
  const awardsCbb =
    v.winner === "split"
      ? [net / 2, net / 2]
      : v.winner === "0"
        ? [net, 0]
        : [0, net];
  return historyRecord.parse({
    version: "finished-hand/1",
    format: "manual",
    bigBlind: "1",
    sbCbb: 50,
    hero: v.hero,
    cards: known,
    board,
    stacksCbb: v.stacks.map(money),
    actions: moves,
    awardsCbb,
    potCbb: pot,
    rakeCbb: rake,
  });
}

export function parseFinishedHand(raw: string): HistoryRecord {
  must(raw.length <= 131072, "每次只导入一手，文本上限 128 KiB");
  const lines = raw
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean);
  must(
    lines.length <= 512 && lines.every((x) => x.length <= 1500),
    "单手行数或行长超出限制",
  );
  const header = lines[0]?.match(
    new RegExp(
      "^(PokerStars(?: Zoom)? Hand|(?:GGPoker )?Poker Hand|GGPoker Hand) #[A-Za-z0-9-]+: +Hold['’]em No Limit +\\(" +
        cash +
        "\\s*\\/\\s*" +
        cash +
        "(?: [A-Z]{3})?\\)(?: - .*|)$",
      "i",
    ),
  );
  must(header, "只接受英文 PokerStars 或 GGPoker 的单手无限注现金桌牌谱");
  const format = /PokerStars/i.test(header[1]) ? "stars" : "gg";
  const bigBlind = header[3],
    money = units(bigBlind),
    sbCbb = money(header[2]);
  must(new Set(lines.join("\n").match(/[$€£¥]/g)).size <= 1, "不支持混合货币");
  const summary = lines.indexOf("*** SUMMARY ***");
  must(
    summary > 0 && summary === lines.lastIndexOf("*** SUMMARY ***"),
    "请粘贴完整且已结算的一手，须含 SUMMARY",
  );
  const table = lines[1]?.match(
    /^Table .+ (\d+)-max Seat #(\d+) is the button$/,
  );
  must(table && Number(table[1]) <= 9, "缺少桌型或按钮座位");
  const button = Number(table[2]);
  let index = 2;
  const seats: { number: number; name: string; stack: number }[] = [];
  while (index < summary && /^Seat /.test(lines[index])) {
    const row = lines[index++].match(
      new RegExp("^Seat (\\d+): (.{1,100}) \\(" + cash + " in chips\\)$"),
    );
    must(
      row && Number(row[1]) >= 1 && Number(row[1]) <= Number(table[1]),
      "只接受全部在座且参与发牌的现金桌",
    );
    seats.push({ number: Number(row[1]), name: row[2], stack: money(row[3]) });
  }
  const n = seats.length;
  must(
    n >= 2 &&
      n <= 9 &&
      seats.some((s) => s.number === button) &&
      new Set(seats.map((s) => s.name)).size === n &&
      new Set(seats.map((s) => s.number)).size === n,
    "座位重复或按钮不明",
  );
  // Anonymous seats are clockwise after the button. In heads-up, BB is OOP.
  const offset = (s: (typeof seats)[number]) =>
    (s.number - button + 10) % 10 || 10;
  seats.sort((a, b) => offset(a) - offset(b));
  function at(name: string) {
    const found = seats.findIndex((s) => s.name === name);
    must(found >= 0, "找不到行动方座位");
    return found;
  }
  const sb = n === 2 ? 1 : 0,
    bb = 1 - sb;
  for (const [seat, blind, amount] of [
    [sb, "small", sbCbb],
    [bb, "big", 100],
  ] as const) {
    const post = lines[index++]?.match(
      new RegExp("^(.{1,100}): posts " + blind + " blind " + cash + "$"),
    );
    must(
      post && at(post[1]) === seat && money(post[2]) === amount,
      "盲注位置或金额不符，暂不支持前注、盲注全下或抓位",
    );
  }
  must(lines[index++] === "*** HOLE CARDS ***", "缺少发牌记录或含额外强制投入");
  const known = Array<string | null>(n).fill(null),
    awardsCbb = Array<number>(n).fill(0);
  const actions: HistoryMove[] = [];
  let board: string[] = [],
    hero = -1,
    street = 0,
    paid = false;
  let refund: HistoryRecord["refund"];
  function reveal(seat: number, s: string) {
    const p = pair(s);
    must(
      !known[seat] ||
        known[seat] === p ||
        known[seat] === p.slice(2) + p.slice(0, 2),
      "同一座位的底牌前后不符",
    );
    known[seat] ??= p;
  }
  for (; index < summary; index++) {
    const line = lines[index];
    const dealt = line.match(/^Dealt to (.{1,100}?) \[([^\]]+)\]$/);
    if (dealt) {
      must(hero < 0 && !actions.length, "仅支持一名可辨认的本人");
      hero = at(dealt[1]);
      reveal(hero, dealt[2]);
      continue;
    }
    if (line.startsWith("Dealt to ")) {
      must(!actions.length);
      at(line.slice(9));
      continue;
    }
    const next = line.match(
      /^\*\*\* (FLOP|TURN|RIVER) \*\*\* \[([^\]]+)\](?: \[([^\]]+)\])?$/,
    );
    if (next) {
      must(
        !paid && ["FLOP", "TURN", "RIVER"][street] === next[1],
        "街道顺序或公共牌不符",
      );
      const previous = cards(next[2]),
        extra = next[3] ? cards(next[3]) : [];
      must(
        !street
          ? previous.length === 3 && !extra.length
          : previous.join("") === board.join("") && extra.length === 1,
        "前后公共牌不一致",
      );
      board = previous.concat(extra);
      street++;
      continue;
    }
    if (/^\*\*\* SHOW ?DOWN \*\*\*$/.test(line)) continue;
    const returned = line.match(
      new RegExp("^Uncalled bet \\(" + cash + "\\) returned to (.{1,100})$"),
    );
    if (returned) {
      must(!paid && !refund, "退回记录重复或位置错误");
      refund = { seat: at(returned[2]), cbb: money(returned[1]) };
      continue;
    }
    const award = line.match(
      new RegExp("^(.{1,100}) collected " + cash + " from pot$"),
    );
    if (award) {
      const who = at(award[1]);
      must(!awardsCbb[who], "不支持多池派奖");
      awardsCbb[who] = money(award[2]);
      paid = true;
      continue;
    }
    const action = line.match(/^(.{1,100}): (.+)$/);
    must(action, "第 " + (index + 1) + " 行无法识别，请核对桌型和行动");
    const seat = at(action[1]),
      text = action[2];
    const shown = text.match(/^shows \[([^\]]+)\](?: .*|)$/);
    if (shown) {
      reveal(seat, shown[1]);
      continue;
    }
    if (/^(?:mucks hand|doesn['’]t show hand|mucks cards)$/.test(text))
      continue;
    must(!paid && !refund, "结算后出现额外行动");
    const allIn = text.endsWith(" and is all-in");
    const word = text.replace(/ and is all-in$/, "");
    const base = { seat, street, allIn };
    if (word === "folds" || word === "checks") {
      actions.push({ ...base, kind: word === "folds" ? "fold" : "check" });
      continue;
    }
    const flat = word.match(new RegExp("^(calls|bets) " + cash + "$"));
    if (flat) {
      actions.push(
        flat[1] === "calls"
          ? { ...base, kind: "call", paidCbb: money(flat[2]) }
          : { ...base, kind: "raise", bet: true, toCbb: money(flat[2]) },
      );
      continue;
    }
    const raise = word.match(
      new RegExp("^raises " + cash + " to " + cash + "$"),
    );
    if (raise) {
      actions.push({
        ...base,
        kind: "raise",
        bet: false,
        raiseCbb: money(raise[1]),
        toCbb: money(raise[2]),
      });
      continue;
    }
    throw Error("第 " + (index + 1) + " 行含未支持行动或特殊结算");
  }
  must(hero >= 0 && paid, "缺少本人底牌或实际派奖记录");
  const settlement = lines[summary + 1]?.match(
    new RegExp("^Total pot " + cash + " \\| Rake " + cash + "(.*)$"),
  );
  must(settlement, "缺少底池与抽水总额，暂不支持边池");
  if (settlement[3]) {
    const fees = settlement[3].split(" | ");
    must(
      fees[0] === "" &&
        fees
          .slice(1)
          .every((s) =>
            /^(?:Jackpot|Bingo|Fortune|Tax|Promo|Drop) [€$£¥]?0(?:\.0+)?$/.test(
              s,
            ),
          ),
      "含额外抽取或不支持的结算",
    );
  }
  let summaryBoard = false;
  for (const line of lines.slice(summary + 2)) {
    const summaryCards = line.match(/^Board \[([^\]]+)\]$/);
    if (summaryCards) {
      must(
        !summaryBoard && cards(summaryCards[1]).join("") === board.join(""),
        "结算牌面与行动不符",
      );
      summaryBoard = true;
      continue;
    }
    const info = line.match(/^Seat (\d+): (.+)$/);
    must(info, "结算中含未支持的额外信息");
    const who = seats.findIndex((s) => s.number === Number(info[1]));
    must(
      who >= 0 && info[2].startsWith(seats[who].name + " "),
      "结算座位不一致",
    );
    const facts = info[2].slice(seats[who].name.length + 1);
    const cardsShown = facts.match(/(?:showed|mucked) \[([^\]]+)\]/);
    if (cardsShown) reveal(who, cardsShown[1]);
    const won = facts.match(new RegExp("(?:won|collected) \\(" + cash + "\\)"));
    if (won) must(awardsCbb[who] === money(won[1]), "结算明细与实际派奖不一致");
  }
  return historyRecord.parse({
    version: "finished-hand/1",
    format,
    bigBlind,
    sbCbb,
    stacksCbb: seats.map((s) => s.stack),
    hero,
    cards: known,
    board,
    actions,
    potCbb: money(settlement[1]),
    rakeCbb: money(settlement[2]),
    awardsCbb,
    ...(refund ? { refund } : {}),
  });
}
