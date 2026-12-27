import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  historyRecord,
  type HistoryItem,
  type HistoryRow,
  type HistoryRecord,
  type HistoryStep,
} from "../../src/modules/play/history-record.ts";
import {
  actionPrice,
  assessPractice,
  practiceTeachingSchema,
} from "../../src/modules/play/practice-evidence.ts";
import { hash } from "../store.ts";
import { historySeed, historyTarget } from "./history-estimate.ts";
import { replayHistory } from "./history-replay.ts";
import { noReadout } from "./practice-study.ts";

// Neither raw nickname nor site ID enters persistence. Preserve actual
// stakes, effective payments and outcomes when matching repeated imports.
function fingerprint(h: HistoryRecord, review: HistoryItem["review"]) {
  return hash([
    h.version,
    Number(h.bigBlind),
    h.sbCbb,
    h.stacksCbb,
    h.hero,
    h.cards,
    h.board,
    h.potCbb,
    h.rakeCbb,
    h.awardsCbb,
    review.steps.map((s) => [s.street, s.seat, s.kind, s.toCbb, s.paidCbb]),
    review.refund,
  ]);
}
function summary(v: HistoryItem): HistoryRow {
  const { record: h, review: r } = v;
  return {
    id: v.id,
    players: h.cards.length,
    format: h.format,
    hero: h.hero,
    board: h.board,
    netCbb: r.netCbb[h.hero],
    steps: h.actions.length,
  };
}
export class OfflineHistories {
  constructor(private db: DatabaseSync) {
    db.exec(
      "CREATE TABLE IF NOT EXISTS finished_histories(id TEXT PRIMARY KEY,digest TEXT UNIQUE NOT NULL,record TEXT NOT NULL,summary TEXT NOT NULL)",
    );
  }
  has(id: string) {
    return !!this.db
      .prepare("SELECT 1 FROM finished_histories WHERE id=?")
      .get(id);
  }
  get(id: string): HistoryItem {
    const row = this.db
      .prepare("SELECT digest,record FROM finished_histories WHERE id=?")
      .get(id);
    if (!row) throw Error("当前工作区没有这份离桌牌谱");
    const record = historyRecord.parse(JSON.parse(String(row.record))),
      review = replayHistory(record);
    const digest = fingerprint(record, review);
    if (digest !== row.digest) throw Error("离桌牌谱身份不匹配");
    return { id, record, review, digest };
  }
  save(record: HistoryRecord) {
    const review = replayHistory(record),
      digest = fingerprint(record, review);
    const found = this.db
      .prepare("SELECT id FROM finished_histories WHERE digest=?")
      .get(digest);
    if (found) return { data: this.get(String(found.id)), save: undefined };
    const id = randomUUID(),
      data = { id, record, review, digest };
    return {
      data,
      save: () =>
        this.db
          .prepare("INSERT INTO finished_histories VALUES(?,?,?,?)")
          .run(
            id,
            digest,
            JSON.stringify(record),
            JSON.stringify(summary(data)),
          ),
    };
  }
  list(offset: number) {
    const rows = this.db
      .prepare(
        "SELECT summary FROM finished_histories ORDER BY rowid DESC LIMIT 20 OFFSET ?",
      )
      .all(offset);
    const total = Number(
      this.db.prepare("SELECT COUNT(*) AS n FROM finished_histories").get()!.n,
    );
    return {
      offset,
      total,
      entries: rows.map((row) => JSON.parse(String(row.summary)) as HistoryRow),
    };
  }
  draft(id: string, decision: number) {
    return historySeed(this.get(id), decision);
  }
  teaching(item: HistoryItem, decision: number) {
    const { step, seats, pair, side, hero } = historyTarget(item, decision);
    const { record, review } = item;
    const first = review.steps.find(
      (v) =>
        v.street > 0 && v.initial.seats.length === 2 && v.index <= decision,
    );
    if (!first) throw Error("从双人起始街才能重建教学依据");
    if (pair(first.initial.stacksCbb).some((v) => v > 20000))
      throw Error("离桌教学支持最高 200 bb 的双人后手");
    const earlier = review.steps.slice(0, first.index).map((s) => ({
      actor: s.seat,
      street: s.street,
      kind: s.kind,
      toCbb: s.toCbb,
      addedCbb: s.paidCbb,
      callCbb: s.callCbb,
      contestablePotCbb: s.contestablePotCbb,
      uncallableCbb: s.potCbb - s.contestablePotCbb,
    }));
    const price = (s: HistoryStep) =>
      actionPrice(
        {
          bets: pair(s.betsCbb),
          stacks: pair(s.stacksCbb),
          pot: s.potCbb,
          street: s.street,
        },
        {
          actor: side(s.seat),
          kind: s.kind,
          ...(s.kind === "raise" ? { amount: s.toCbb } : {}),
        },
      );
    const offline = {
      kind: "finished-hand/1" as const,
      players: record.cards.length,
      oop: seats[0],
      ip: seats[1],
      sbCbb: record.sbCbb,
      earlier,
    };
    const rootHash = hash([
      offline,
      first.board,
      first.potCbb,
      pair(first.stacksCbb),
      hero,
    ]);
    return practiceTeachingSchema.parse(
      assessPractice({
        version: "practice-review/1",
        handId: item.id,
        decision,
        revision: 1,
        hero,
        seat: hero,
        rootHash,
        offline,
        study: null,
        combo: record.cards[record.hero]!,
        board: step.board,
        potCbb: step.potCbb,
        betsCbb: pair(step.betsCbb),
        stacksCbb: pair(step.stacksCbb),
        prefix: review.steps.slice(first.index, decision).map(price),
        actual: price(step),
        guided: false,
        ...noReadout("approximate"),
      }),
    );
  }
}
