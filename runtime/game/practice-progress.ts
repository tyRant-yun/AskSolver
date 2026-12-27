import type { DatabaseSync } from "node:sqlite";
import {
  profileDetail,
  summarizeProfile,
  type ProfileDetail,
} from "./player-profile.ts";
import type { Topic } from "../../src/modules/play/player-profile.ts";
import type { PracticeRoot } from "../../src/modules/play/practice.ts";
import { hash } from "../store.ts";
import type { PracticeReview } from "../../src/modules/play/practice-evidence.ts";
import {
  practiceProgressSchema,
  type PracticeGrade,
  type PracticeProgress,
} from "../../src/modules/play/practice-progress.ts";

type Group = PracticeProgress["groups"][number];
type Sample = Pick<Group, "hero" | "street" | "facing"> & {
  key: string;
  handId: string;
  decision: number;
  lossBb: number | null;
};
type Prepared = {
  status: PracticeGrade["status"];
  sample?: Sample;
  detail?: { key: string; row: ProfileDetail };
};

// Imported histories and plays from before a reset can still be inspected,
// but cannot silently recreate local progress.
export class PracticeProgressStore {
  constructor(private db: DatabaseSync) {
    db.exec(`CREATE TABLE IF NOT EXISTS practice_deals(hand TEXT PRIMARY KEY,deal TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS practice_profile(
      sample TEXT PRIMARY KEY, hand TEXT NOT NULL, decision INTEGER NOT NULL,
      dealt TEXT NOT NULL, data TEXT NOT NULL, UNIQUE(hand,decision));
    CREATE INDEX IF NOT EXISTS practice_profile_order ON practice_profile(dealt DESC,hand,decision DESC);
    CREATE TABLE IF NOT EXISTS practice_decisions(
      sample TEXT PRIMARY KEY,hand TEXT NOT NULL,decision INTEGER NOT NULL,
      hero INTEGER NOT NULL,street INTEGER NOT NULL,facing TEXT NOT NULL,loss REAL,
      CHECK(loss IS NULL OR loss>0), UNIQUE(hand,decision)
    );`);
  }
  register(handId: string, seed: string) {
    this.db
      .prepare("INSERT INTO practice_deals VALUES(?,?)")
      .run(handId, hash(["practice-deal/1", seed]));
  }
  prepare(
    review: PracticeReview,
    context?: { root: PracticeRoot; created: string; topics?: Topic[] },
  ): Prepared {
    if (review.seat !== review.hero) return { status: "excluded" };
    if (
      review.experiment ||
      review.guided ||
      (!context && review.verdict === "unrated")
    )
      return { status: "unrated" };
    const entry = this.db
      .prepare("SELECT deal FROM practice_deals WHERE hand=?")
      .get(review.handId);
    if (!entry)
      return { status: review.verdict === "unrated" ? "unrated" : "excluded" };
    // Same seeded exercise and physical decision, even with a different answer.
    const key = hash([
      entry.deal,
      review.rootHash,
      review.hero,
      review.combo,
      review.board,
      review.prefix,
    ]);
    if (
      this.db
        .prepare("SELECT 1 FROM practice_decisions WHERE sample=?")
        .get(key)
    )
      return { status: "duplicate" };
    const previous = this.db
      .prepare("SELECT hand FROM practice_profile WHERE sample=?")
      .get(key);
    if (previous && previous.hand !== review.handId)
      return { status: "duplicate" };
    const detail = context
      ? {
          key,
          row: profileDetail(
            review,
            context.root,
            String(entry.deal),
            context.created,
            context.topics,
          ),
        }
      : undefined;
    if (review.verdict === "unrated")
      return { status: "unrated", detail: previous ? undefined : detail };
    const { hero, handId, decision, actual } = review;
    const facing =
      actual.callCbb === 0
        ? "open"
        : review.betsCbb[hero] === 0
          ? "bet"
          : "raise";
    return {
      status: "counted",
      detail,
      sample: {
        key,
        hero,
        handId,
        decision,
        street: actual.street,
        facing,
        lossBb: review.verdict === "loss" ? review.lossBb : null,
      },
    };
  }
  record(s: Sample) {
    this.db
      .prepare("INSERT INTO practice_decisions VALUES(?,?,?,?,?,?,?)")
      .run(s.key, s.handId, s.decision, s.hero, s.street, s.facing, s.lossBb);
  }
  recordDetail({ key, row }: NonNullable<Prepared["detail"]>) {
    this.db
      .prepare(
        "INSERT INTO practice_profile VALUES(?,?,?,?,?) ON CONFLICT(sample) DO UPDATE SET data=excluded.data WHERE practice_profile.hand=excluded.hand",
      )
      .run(key, row.handId, row.decision, row.dealt, JSON.stringify(row));
  }
  private *details() {
    for (const r of this.db
      .prepare(
        "SELECT data FROM practice_profile ORDER BY dealt DESC,hand,decision DESC",
      )
      .iterate())
      yield JSON.parse(String(r.data)) as ProfileDetail;
  }
  profile() {
    const rated = Number(
      this.db.prepare("SELECT count(*) AS n FROM practice_decisions").get()!.n,
    );
    return summarizeProfile(this.details(), rated);
  }
  reset() {
    this.db.exec(
      "DELETE FROM practice_profile; DELETE FROM practice_decisions; DELETE FROM practice_deals;",
    );
  }
  read(): PracticeProgress {
    const rows = this.db
      .prepare(
        `WITH decisions AS (
    SELECT *, ROW_NUMBER() OVER(PARTITION BY hero,street,facing ORDER BY loss DESC,rowid DESC) AS rank,
      COUNT(*) OVER(PARTITION BY hero,street,facing) AS n,
      COUNT(loss) OVER(PARTITION BY hero,street,facing) AS mistakes,
      AVG(loss) OVER(PARTITION BY hero,street,facing) AS average
    FROM practice_decisions)
    SELECT * FROM decisions WHERE rank=1 ORDER BY hero,street,facing`,
      )
      .all();
    let opportunities = 0,
      errors = 0;
    const groups = rows
      .map((row) => {
        const n = Number(row.n),
          k = Number(row.mistakes),
          errorRate = k / n,
          meanLossBb = k ? Number(row.average) : null;
        opportunities += n;
        errors += k;
        // Shrink small samples with eight neutral opportunities for ranking only.
        // Rates and average cost in the UI remain unadjusted observations.
        const priority = errorRate * (meanLossBb ?? 0) * (n / (n + 8));
        return {
          hero: row.hero,
          street: row.street,
          facing: row.facing,
          opportunities: n,
          errors: k,
          priority,
          errorRate,
          meanLossBb,
          focus: k
            ? { handId: row.hand, decision: row.decision, lossBb: row.loss }
            : null,
        };
      })
      .sort(
        (a, b) => b.priority - a.priority || b.opportunities - a.opportunities,
      );
    return practiceProgressSchema.parse({
      version: "practice-progress/1",
      opportunities,
      errors,
      groups,
    });
  }
}
