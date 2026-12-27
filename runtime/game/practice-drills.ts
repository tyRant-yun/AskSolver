import type { DatabaseSync } from "node:sqlite";
import { randomInt } from "node:crypto";
import {
  drillKind,
  drillQuestionSchema,
  dailyPlanSchema,
  drillResultSchema,
  type DrillMode,
  type DrillKind,
  type DrillAnswer,
  type DailyPlan,
} from "../../src/modules/play/practice-drills.ts";
import type {
  Topic,
  PlayerProfile,
} from "../../src/modules/play/player-profile.ts";
import {
  arithmetic,
  fromArchive,
  markCard,
  repeatCard,
  type Card,
  type Ref,
  type ReviewAt,
} from "./practice-deck.ts";
import type { PracticeProgressStore } from "./practice-progress.ts";

export const localDay = (v: Date) =>
  [
    v.getFullYear(),
    String(v.getMonth() + 1).padStart(2, "0"),
    String(v.getDate()).padStart(2, "0"),
  ].join("-");
function dueDate(day: string, box: number) {
  const date = new Date(day + "T12:00:00Z");
  date.setUTCDate(date.getUTCDate() + [1, 2, 4, 8, 16][box]);
  return date.toISOString().slice(0, 10);
}
function drillFor(topic: Topic): DrillKind {
  if (topic === "blocker") return "blocker";
  if (
    topic === "overbet" ||
    topic === "vs-overbet" ||
    topic === "vs-raise" ||
    topic === "check-raise"
  )
    return "sizing";
  if (topic === "bluff-catch" || topic === "vs-bet") return "adjust";
  if (topic === "protection" || topic === "thin-value") return "range";
  return "frequency";
}
function trainingFocus(profile: PlayerProfile) {
  // Do not promote custom training selections as a diagnosis.
  const f = profile.groups.find(
    (g) =>
      g.support !== "few" &&
      g.support !== "none" &&
      g.errors >= 2 &&
      g.meanLossBb !== null,
  );
  return f
    ? {
        topic: f.topic,
        rated: f.rated,
        errors: f.errors,
        meanLossBb: f.meanLossBb!,
      }
    : null;
}
export class DrillStore {
  constructor(
    private db: DatabaseSync,
    private progress: PracticeProgressStore,
    private review: ReviewAt,
    private now: () => Date = () => new Date(),
  ) {
    db.exec(`CREATE TABLE IF NOT EXISTS practice_question(singleton INTEGER PRIMARY KEY CHECK(singleton=1),id TEXT NOT NULL,doc TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS practice_attempts(id TEXT PRIMARY KEY,day TEXT NOT NULL,kind TEXT NOT NULL,level INTEGER NOT NULL,correct INTEGER,hand TEXT,decision INTEGER);
    CREATE INDEX IF NOT EXISTS practice_attempt_day ON practice_attempts(day);
    CREATE INDEX IF NOT EXISTS practice_attempt_hand ON practice_attempts(hand,decision);
    CREATE TABLE IF NOT EXISTS practice_repetition(card TEXT PRIMARY KEY,kind TEXT NOT NULL,due TEXT NOT NULL,box INTEGER NOT NULL,doc TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS practice_due ON practice_repetition(due);`);
  }
  activeId() {
    return this.db
      .prepare("SELECT id FROM practice_question WHERE singleton=1")
      .get()?.id as string | undefined;
  }
  private active(id?: string) {
    const found = this.db
      .prepare("SELECT id,doc FROM practice_question WHERE singleton=1")
      .get();
    if (!found || (id && found.id !== id))
      throw Error("该题已结束或题号不同，请重新读取当前题");
    const card = JSON.parse(String(found.doc)) as Card;
    card.q = drillQuestionSchema.parse(card.q);
    if (card.q.id !== found.id) throw Error("当前题身份不一致");
    return card;
  }
  question() {
    return this.activeId() ? this.active().q : null;
  }
  private candidates(onlyErrors: boolean) {
    // Scope to independently reviewed local hands, excluding older records without an item.
    const row = this.db
      .prepare(
        `SELECT d.hand,d.decision,COUNT(a.id) AS seen FROM practice_decisions d
     INNER JOIN practice_profile p ON d.sample=p.sample LEFT JOIN practice_attempts a ON d.hand=a.hand AND d.decision=a.decision
     WHERE (?=0 OR d.loss IS NOT NULL)
     GROUP BY d.hand,d.decision ORDER BY seen ASC,d.loss DESC,p.dealt DESC,d.decision DESC LIMIT 1`,
      )
      .get(Number(onlyErrors));
    return row
      ? {
          ref: {
            handId: String(row.hand),
            decision: Number(row.decision),
          } satisfies Ref,
          seen: Number(row.seen),
        }
      : null;
  }
  plan(): DailyPlan {
    const day = localDay(this.now());
    const attempts = this.db
      .prepare(
        "SELECT COUNT(*) AS n,SUM(correct) AS k,COUNT(*)-COUNT(correct) AS u FROM practice_attempts WHERE day=?",
      )
      .get(day)!;
    const sources = this.db
      .prepare(
        "SELECT COUNT(*) AS n,COUNT(d.loss) AS k FROM practice_decisions d JOIN practice_profile p ON d.sample=p.sample",
      )
      .get()!;
    const scheduled = this.db
      .prepare(
        "SELECT SUM(box=0) AS retry,SUM(due<=?) AS due FROM practice_repetition",
      )
      .get(day)!;
    const dueCount = Number(scheduled.due),
      retryCount = Number(scheduled.retry),
      archiveCount = Number(sources.n),
      mistakeCount = Number(sources.k);
    const completed = Number(attempts.n);
    const skills = drillKind.options.map((kind) => {
      const recent = this.db
        .prepare(
          "SELECT correct FROM practice_attempts WHERE kind=? AND correct IS NOT NULL ORDER BY rowid DESC LIMIT 8",
        )
        .all(kind);
      const right = recent.filter((v) => v.correct === 1).length;
      const level =
        recent.length === 8 && right >= 7
          ? 3
          : recent.length >= 4 &&
              recent.slice(0, 4).filter((v) => v.correct === 1).length >= 3
            ? 2
            : 1;
      const n = this.db
        .prepare(
          "SELECT COUNT(*) AS n,SUM(correct) AS k FROM practice_attempts WHERE kind=? AND correct IS NOT NULL",
        )
        .get(kind)!;
      const due = this.db
        .prepare("SELECT MIN(due) AS d FROM practice_repetition WHERE kind=?")
        .get(kind)!.d;
      return {
        kind,
        level,
        completed: Number(n.n),
        correct: Number(n.k),
        due: due ? String(due) : null,
      };
    });
    const focus = trainingFocus(this.progress.profile());
    const goal = skills.every((s) => s.level === 3)
      ? 10
      : skills.some((s) => s.level >= 2)
        ? 8
        : 6;
    const skill = (k: DrillKind) => skills.find((s) => s.kind === k)!;
    const [fresh] = [...skills].sort(
      (a, b) => a.completed - b.completed || a.level - b.level,
    );
    let next: DailyPlan["next"] = {
      mode: fresh.kind,
      level: fresh.level,
      reason: "balance",
    };
    if (dueCount) {
      const first = this.nextCard("due")!;
      next = { mode: "due", level: first.q.level, reason: "due" };
    } else if (
      mistakeCount &&
      this.candidates(true)?.seen === 0 &&
      completed % 3 === 0
    ) {
      next = {
        mode: "mistake",
        level: skill("choice").level,
        reason: "mistake",
      };
    } else if (archiveCount && completed % 3 === 1) {
      const kind = completed % 2 === 0 ? "choice" : "frequency";
      next = {
        mode: kind === "choice" ? "archive" : "archive-frequency",
        level: skill(kind).level,
        reason: "archive",
      };
    } else if (focus && completed % 3 === 2) {
      const kind = drillFor(focus.topic);
      next = { mode: kind, level: skill(kind).level, reason: "focus" };
    }
    return dailyPlanSchema.parse({
      version: "practice-plan/1",
      day,
      today: {
        completed,
        correct: Number(attempts.k),
        unrated: Number(attempts.u),
        goal,
      },
      dueCount,
      retryCount,
      archiveCount,
      mistakeCount,
      focus,
      next,
      skills,
    });
  }
  private nextCard(mode: "due" | "retry") {
    const row =
      mode === "due"
        ? this.db
            .prepare(
              "SELECT doc FROM practice_repetition WHERE due<=? ORDER BY due,box,rowid LIMIT 1",
            )
            .get(localDay(this.now()))
        : this.db
            .prepare(
              "SELECT doc FROM practice_repetition WHERE box=0 ORDER BY rowid DESC LIMIT 1",
            )
            .get();
    return row ? (JSON.parse(String(row.doc)) as Card) : undefined;
  }
  async start(requested: DrillMode) {
    if (this.activeId()) throw Error("请先完成当前题");
    const plan = this.plan();
    const mode =
      requested === "daily"
        ? plan.next.mode
        : requested === "mixed"
          ? drillKind.options[randomInt(drillKind.options.length)]
          : requested;
    const level = (kind: DrillKind) =>
      plan.skills.find((s) => s.kind === kind)!.level;
    let card: Card;
    if (mode === "due" || mode === "retry") {
      const prev = this.nextCard(mode);
      if (!prev) throw Error("暂无这类待复习题");
      card = await repeatCard(this.review, prev);
    } else if (
      mode === "archive" ||
      mode === "archive-frequency" ||
      mode === "mistake"
    ) {
      const c = this.candidates(mode === "mistake");
      if (!c) throw Error("暂无可用的本人原档决定，请先完成并复盘研究练习");
      const freq = mode === "archive-frequency";
      card = await fromArchive(
        this.review,
        c.ref,
        freq,
        level(freq ? "frequency" : "choice"),
      );
    } else {
      const kind = drillKind.parse(mode);
      card = arithmetic(kind, level(kind));
    }
    return {
      data: card.q,
      save: () =>
        this.db
          .prepare("INSERT INTO practice_question VALUES(1,?,?)")
          .run(card.q.id, JSON.stringify(card)),
    };
  }
  private clear(id: string) {
    if (
      !this.db.prepare("DELETE FROM practice_question WHERE id=?").run(id)
        .changes
    )
      throw Error("当前题已被关闭");
  }
  cancel(id: string) {
    if (this.activeId() !== id) throw Error("当前题号不一致");
    return { data: { cancelled: true }, save: () => this.clear(id) };
  }
  async answer(id: string, answer: DrillAnswer) {
    const card = this.active(id),
      { q, key, ref } = card;
    const score = await markCard(this.review, card, answer);
    const day = localDay(this.now());
    const prior = this.db
      .prepare("SELECT box FROM practice_repetition WHERE card=?")
      .get(key);
    // Only incorrect answers create a schedule. A neutral verdict changes no interval.
    const box =
      score.correct === null
        ? null
        : !score.correct
          ? 0
          : prior
            ? Number(prior.box) + 1
            : null;
    const nextDue = box !== null && box < 5 ? dueDate(day, box) : null;
    const data = drillResultSchema.parse({ id, ...score, nextDue });
    return {
      data,
      save: () => {
        this.clear(id);
        this.db
          .prepare("INSERT INTO practice_attempts VALUES(?,?,?,?,?,?,?)")
          .run(
            id,
            day,
            q.kind,
            q.level,
            score.correct === null ? null : Number(score.correct),
            ref?.handId ?? null,
            ref?.decision ?? null,
          );
        if (box !== null) {
          this.db
            .prepare("DELETE FROM practice_repetition WHERE card=?")
            .run(key);
          if (nextDue)
            this.db
              .prepare("INSERT INTO practice_repetition VALUES(?,?,?,?,?)")
              .run(key, q.kind, nextDue, box, JSON.stringify(card));
        }
      },
    };
  }
  reset() {
    this.db.exec(
      "DELETE FROM practice_repetition; DELETE FROM practice_attempts;",
    );
  }
}
