import { practicalHandRank } from "../../engines/policy-core/practical.ts";
import {
  historyRecord,
  type HistoryRecord,
  type HistoryFrame,
  type HistoryStep,
  type HistoryReview,
} from "../../src/modules/play/history-record.ts";
import { splitCombo } from "./practice-deal.ts";

const sum = (a: readonly number[]) => a.reduce((s, n) => s + n, 0);
function check(condition: unknown, reason: string): asserts condition {
  if (!condition) throw Error(reason);
}
export function replayHistory(input: HistoryRecord): HistoryReview {
  const h = historyRecord.parse(input),
    n = h.cards.length,
    bb = n === 2 ? 0 : 1,
    sb = 1 - bb;
  const all = [...h.board, ...h.cards.flatMap((c) => (c ? splitCombo(c) : []))];
  check(new Set(all).size === all.length, "底牌或公共牌出现重复的物理牌");
  const stacks = [...h.stacksCbb],
    bets = Array<number>(n).fill(0);
  check(stacks[sb] > h.sbCbb && stacks[bb] > 100, "暂不支持盲注全下");
  bets[sb] = h.sbCbb;
  bets[bb] = 100;
  stacks[sb] -= h.sbCbb;
  stacks[bb] -= 100;
  let pot = sum(bets);
  const seats = Array.from({ length: n }, (_, i) => i),
    live = new Set(seats);
  const steps: HistoryStep[] = [];
  let index = 0,
    refund: HistoryReview["refund"] = null;
  for (let street = 0; street <= 3; street++) {
    if (street) bets.fill(0);
    const board = street ? h.board.slice(0, street + 2) : [];
    check(!street || board.length === street + 2, "缺少当前街公共牌");
    const initial: HistoryFrame = {
      potCbb: pot,
      first: index,
      seats: [...live],
      stacksCbb: [...stacks],
    };
    let high = street ? 0 : 100,
      lastRaise = 100,
      cursor = street ? 0 : bb + 1;
    const lastActed = Array<number | null>(n).fill(null);
    const pending = new Set([...live].filter((i) => stacks[i] > 0));
    while (live.size > 1 && pending.size) {
      if (pending.size === 1) {
        const [remaining] = pending;
        if (
          bets[remaining] === high &&
          ![...live].some((s) => s !== remaining && stacks[s] > 0)
        )
          break;
      }
      const a = h.actions[index];
      const pos = "第 " + (index + 1) + " 步";
      check(a && a.street === street, pos + "未完成当前街，不能提前发牌或结算");
      let seat = cursor % n;
      while (!pending.has(seat)) seat = (seat + 1) % n;
      check(seat === a.seat, pos + "行动顺序错误");
      const owed = high - bets[seat],
        call = Math.min(owed, stacks[seat]);
      const aggressive = a.kind === "raise",
        old = bets[seat];
      check(
        aggressive === (a.toCbb !== undefined) &&
          (!a.bet || aggressive) &&
          (aggressive || a.raiseCbb === undefined) &&
          (a.paidCbb === undefined || a.kind === "call"),
        pos + "行动金额字段冲突",
      );
      const to = aggressive ? a.toCbb! : old + (a.kind === "call" ? call : 0);
      const paid = to - old;
      const contestable =
        live.size === 2 ? pot - Math.max(0, owed - call) : pot;
      const before: HistoryStep = {
        index,
        street,
        hero: h.hero,
        seat,
        kind: a.kind,
        board,
        initial,
        potCbb: pot,
        betsCbb: [...bets],
        stacksCbb: [...stacks],
        live: [...live],
        owedCbb: owed,
        callCbb: call,
        contestablePotCbb: contestable,
        toCbb: to,
        paidCbb: paid,
      };
      if (a.kind === "fold") {
        check(owed > 0, pos + "未面对下注，不能按弃牌记账");
        live.delete(seat);
      } else if (a.kind === "check") {
        check(!owed, pos + "尚未跟齐，不能过牌");
      } else if (a.kind === "call") {
        check(
          call > 0 && (a.paidCbb === undefined || a.paidCbb === call),
          pos + "跟注金额与有效待跟不符",
        );
      } else {
        const increment = to - high,
          acted = lastActed[seat];
        check(
          increment > 0 &&
            paid <= stacks[seat] &&
            (a.raiseCbb === undefined || a.raiseCbb === increment),
          pos + "加注幅度或总额错误",
        );
        check(
          a.bet === undefined || a.bet === (high === 0),
          pos + "首次下注与加注语义冲突",
        );
        check(
          acted === null || high - acted >= lastRaise,
          pos + "短全下未重新开放加注",
        );
        check(
          [...live].some((s) => s !== seat && stacks[s] > 0),
          pos + "没有可响应的对方",
        );
        check(
          increment >= lastRaise || paid === stacks[seat],
          pos + "低于最小加注且并非全下",
        );
        if (increment >= lastRaise) lastRaise = increment;
        high = to;
        for (const i of live) if (i !== seat && stacks[i] > 0) pending.add(i);
      }
      pot += paid;
      stacks[seat] -= paid;
      bets[seat] = to;
      check(
        a.allIn === undefined || a.allIn === (stacks[seat] === 0),
        pos + "全下标记与实际后手不符",
      );
      pending.delete(seat);
      lastActed[seat] = to;
      steps.push(before);
      index++;
      cursor = seat + 1;
    }
    check(h.actions[index]?.street !== street, "本街闭合后仍有行动");
    const ordered = seats.slice().sort((a, b) => bets[b] - bets[a]);
    const gap = bets[ordered[0]] - bets[ordered[1]];
    if (gap) {
      const seat = ordered[0];
      check(
        live.has(seat) &&
          !refund &&
          (live.size === 1 || [...live].some((i) => !stacks[i])),
        "未跟筹码归属不明确",
      );
      refund = { seat, cbb: gap };
      pot -= gap;
      stacks[seat] += gap;
      bets[seat] -= gap;
    }
    const committed = [...live].filter((i) => stacks[i] === 0);
    if (committed.length && live.size > 2)
      check(
        [...live].every((i) => bets[i] === bets[committed[0]]) &&
          live.size - committed.length <= 1,
        "暂不支持边池或多方全下后的继续行动",
      );
    if (live.size === 1) {
      check(h.board.length === board.length, "弃牌结束后不能补发未知公共牌");
      break;
    }
    if (committed.length || street === 3) {
      check(h.board.length === 5, "未完成摊牌发牌");
      break;
    }
  }
  check(index === h.actions.length, "本手已结束，存在额外行动");
  if (h.refund)
    check(
      refund?.seat === h.refund.seat && refund.cbb === h.refund.cbb,
      "未跟注的退回金额或座位不符",
    );
  check(
    pot === h.potCbb && h.rakeCbb < pot && sum(h.awardsCbb) + h.rakeCbb === pot,
    "净底池、派奖和抽水不守恒",
  );
  const winners = seats.filter((i) => h.awardsCbb[i] > 0);
  check(
    winners.every((i) => live.has(i)),
    "弃牌玩家不能获得底池",
  );
  let showdown: HistoryReview["showdown"] =
    live.size === 1 ? "fold" : "unknown";
  if (live.size > 1 && [...live].every((i) => h.cards[i])) {
    const ranked = [...live].map((i) => ({
      seat: i,
      rank: practicalHandRank([...h.board, ...splitCombo(h.cards[i]!)]),
    }));
    const best = Math.max(...ranked.map((v) => v.rank)),
      top = ranked.filter((v) => v.rank === best);
    check(
      winners.length === top.length &&
        top.every((v) => winners.includes(v.seat)),
      "摊牌胜负与实际派奖不符",
    );
    showdown = "verified";
  }
  const payout = winners.map((i) => h.awardsCbb[i]);
  check(
    Math.max(...payout) - Math.min(...payout) <= 1,
    "分池金额差距过大，暂不支持边池",
  );
  const netCbb = seats.map((i) => stacks[i] + h.awardsCbb[i] - h.stacksCbb[i]);
  check(sum(netCbb) === -h.rakeCbb, "手牌收支不守恒");
  // Highlights are prices, never claims of a mistake.
  const price = (s: HistoryStep) =>
    Math.max(s.callCbb, s.paidCbb) / Math.max(1, s.contestablePotCbb);
  const key = steps
    .filter(
      (s) => s.seat === h.hero && s.street > 0 && (s.callCbb || s.paidCbb),
    )
    .sort((a, b) => price(b) - price(a) || b.index - a.index)
    .slice(0, 3)
    .map((s) => s.index);
  return { steps, refund, netCbb, showdown, key };
}
