import { randomBytes, randomUUID } from "node:crypto";
import type { PracticeOptions } from "./practice-gateway.ts";
import {
  PracticeMiss,
  noReadout,
  type StudyReadout,
} from "./practice-study.ts";
import type { Hand } from "./service.ts";
import type { Rules } from "./rules.ts";
import {
  practiceSnapshotSchema,
  returnedChips,
} from "../../src/modules/play/practice-snapshot.ts";
import {
  draw,
  newPractice,
  practiceSetup,
  practiceDeck,
} from "./practice-deal.ts";
import {
  opponentId,
  practiceDistribution,
  practiceObservation,
  practiceProfileHash,
  samplePractice,
} from "./practice-opponent.ts";
import {
  actionPrice,
  assessPractice,
  practiceSeat,
  practiceTeachingSchema,
  type PracticeAction,
} from "../../src/modules/play/practice-evidence.ts";
import type { GameAction, RuleView } from "../../src/modules/play/domain.ts";
import type {
  PracticeRoot,
  PracticeStart,
  PracticeSession,
} from "../../src/modules/play/practice.ts";
import { practicalCombo } from "../../engines/policy-core/practical.ts";
import { hash } from "../store.ts";

function needSpot(hand: Hand) {
  if (!hand.practice) throw Error("此手牌没有指定局面快照");
  return hand.practice;
}
const miss = (error: unknown) =>
  error instanceof PracticeMiss ? error.causeCode : "unavailable";
export function pricedActions(root: PracticeRoot, events: RuleView["events"]) {
  const history: PracticeAction[] = [],
    bets = [0, 0],
    stacks = [...root.stacksCbb];
  let pot = root.potCbb,
    street = root.board.length - 2;
  for (const event of events) {
    if (event.street !== street) {
      if (street + 1 !== event.street || bets[0] !== bets[1])
        throw Error("行动与街道不符");
      bets.fill(0);
      street = event.street;
    }
    const a = actionPrice({ bets, stacks, pot, street }, event);
    bets[a.actor] = a.toCbb;
    stacks[a.actor] -= a.addedCbb;
    pot += a.addedCbb;
    history.push(a);
  }
  return history;
}

export class PracticeRuntime {
  private pending = new Map<
    string,
    { id: string; controller: AbortController }
  >();
  constructor(
    private rules: Rules,
    private options: PracticeOptions = {},
  ) {}
  cancel(handId: string, key: string) {
    const pending = this.pending.get(key);
    if (pending?.id !== handId) return false;
    pending.controller.abort();
    return true;
  }
  close() {
    for (const { controller } of this.pending.values()) controller.abort();
    this.pending.clear();
  }
  onDeal() {
    this.close();
    this.options.onDeal?.();
  }
  list(offset: number, limit: number) {
    return (
      this.options.studies?.list(offset, limit) ?? {
        offset,
        total: 0,
        entries: [],
      }
    );
  }
  async preview(studyId: string) {
    if (!this.options.studies) throw Error("当前主机没有接入只读档库");
    try {
      return await this.options.studies.load(studyId);
    } catch (error) {
      throw Error(
        error instanceof PracticeMiss
          ? error.message
          : "无法打开此研究，请核对档案、回执与本机引擎",
      );
    }
  }
  private replay(hand: Hand, actions = hand.actions) {
    return this.rules.replay({
      players: 2,
      deck: hand.deck,
      actions,
      ...practiceSetup(needSpot(hand).root),
    });
  }
  async start(config: PracticeStart, number: number): Promise<Hand> {
    const preview =
      config.source.kind === "study"
        ? await this.preview(config.source.studyId)
        : undefined;
    const deal = newPractice(config, practiceProfileHash, preview?.root);
    return this.create(deal, number, [], []);
  }
  snapshot(hand: Hand) {
    const p = needSpot(hand),
      state = hand.state;
    if (!state.complete || hand.stopped) throw Error("请完成本手后查看复盘");
    const actions = pricedActions(p.root, state.events);
    return practiceSnapshotSchema.parse({
      version: "practice-snapshot/1",
      handId: hand.id,
      number: hand.number,
      revision: hand.revision,
      created: hand.created,
      hero: p.hero,
      root: p.root,
      rootHash: p.rootHash,
      opponent: p.opponent,
      profileHash: p.profileHash,
      ...(p.switchedAt !== undefined ? { switchedAt: p.switchedAt } : {}),
      ...(p.repeat ? { repeat: p.repeat } : {}),
      actions,
      combos: state.holes.map((cards) => practicalCombo(cards)),
      board: state.board,
      returnedCbb: returnedChips(actions),
      finalStacksCbb: state.stacks,
      payoffsCbb: state.payoffs,
      bot: hand.botDecisions,
    });
  }
  async repeat(source: Hand, number: number, decision?: number) {
    const p = needSpot(source);
    if (!source.state.complete || source.stopped)
      throw Error("只能重练已完成的手牌");
    if (decision !== undefined && source.actions[decision]?.actor !== p.hero)
      throw Error("只能从本人已作答的决定开始");
    if (
      p.root.study &&
      (await this.preview(p.root.study.studyId)).rootHash !== p.rootHash
    )
      throw Error("原研究条件已更改，无法按同一档重练");
    const practice: PracticeSession = {
      version: p.version,
      root: p.root,
      rootHash: p.rootHash,
      hero: p.hero,
      opponent: p.opponent,
      profileHash: p.profileHash,
      seed: decision === undefined ? randomBytes(24).toString("hex") : p.seed,
    };
    const prefix = decision ?? 0;
    if (decision !== undefined) {
      practice.repeat = { handId: source.id, from: decision };
      if (p.heroCombo) practice.heroCombo = p.heroCombo;
      if (p.switchedAt !== undefined && p.switchedAt <= decision)
        practice.switchedAt = p.switchedAt;
    }
    return this.create(
      { practice, hero: p.hero, deck: practiceDeck(practice) },
      number,
      source.actions.slice(0, prefix),
      (source.botDecisions ?? []).filter((d) => d.sequence < prefix),
    );
  }
  private async create(
    deal: ReturnType<typeof newPractice>,
    number: number,
    actions: GameAction[],
    botDecisions: NonNullable<Hand["botDecisions"]>,
  ): Promise<Hand> {
    const state = await this.rules.replay({
      players: 2,
      actions,
      deck: deal.deck,
      ...practiceSetup(deal.practice.root),
    });
    const hand: Hand = {
      ...deal,
      state,
      id: randomUUID(),
      players: 2,
      created: new Date().toISOString(),
      number,
      revision: 0,
      actions,
      marks: [],
      botDecisions,
    };
    await this.advance(hand);
    this.transition(hand, -1, 0);
    return hand;
  }
  private transition(hand: Hand, fromRevision: number, fromAction: number) {
    hand.transition = {
      batchId: hash([hand.id, hand.revision, hand.actions]),
      fromRevision,
      toRevision: hand.revision,
      fromAction,
      toAction: hand.actions.length,
    };
  }
  async control(hand: Hand, operation: "stop" | "resume" | "approximate") {
    const p = needSpot(hand);
    const before = hand.revision,
      count = hand.actions.length;
    delete hand.transition;
    if (operation === "stop") hand.stopped = true;
    else {
      if (!p.pause || !p.root.study || p.switchedAt !== undefined)
        throw Error("当前没有可恢复的暂停节点");
      if (operation === "approximate") p.switchedAt = count;
      delete p.pause;
      await this.advance(hand);
    }
    hand.revision++;
    if (hand.actions.length !== count) this.transition(hand, before, count);
  }
  private async policy(
    p: PracticeSession,
    s: ReturnType<typeof practiceObservation>,
    own?: string[],
  ) {
    try {
      if (!this.options.studies)
        throw new PracticeMiss("unavailable", "尚未接入研究库");
      const r = await this.options.studies.play(p.root, s, own);
      if (own) {
        if (!r.row) throw new PracticeMiss("mismatch", "无同档组合策略");
        return r.row;
      }
      if (r.sizesCbb) p.sizesCbb = r.sizesCbb;
    } catch (error) {
      p.pause = miss(error);
    }
  }
  async advance(hand: Hand) {
    const p = needSpot(hand);
    delete p.sizesCbb;
    if (p.profileHash !== practiceProfileHash)
      throw Error("练习对手版本已更改，请保留记录后重开");
    while (!hand.state.complete) {
      if (hand.actions.length >= 300) throw Error("指定局面超过本手限制");
      const start = performance.now(),
        sequence = hand.actions.length,
        id = opponentId(p, sequence);
      const s = practiceObservation(p.root, hand.state);
      const style = p.switchedAt === undefined ? p.opponent : "balanced";
      if (s.actor === hand.hero) {
        // Hero sees only public sizes. Never send Hero's cards for a live policy lookup.
        if (style === "policy") await this.policy(p, s);
        return;
      }
      const own = hand.state.holes[s.actor];
      const row =
        style === "policy"
          ? await this.policy(p, s, own)
          : practiceDistribution(
              s,
              own,
              p.root.ranges[hand.hero],
              style,
              p.root.betPotFractions,
            );
      if (!row) return;
      const chosen = samplePractice(row, draw(p.seed, "action", sequence));
      hand.actions.push(chosen);
      (hand.botDecisions ??= []).push({
        sequence,
        actor: s.actor,
        requested: id,
        executed: id,
        elapsedMs: performance.now() - start,
      });
      hand.state = await this.replay(hand);
    }
  }
  async review(hand: Hand, decision: number, teaching: boolean, key?: string) {
    const p = needSpot(hand);
    const chosen: GameAction | undefined = hand.actions[decision];
    if (!chosen) throw Error("原决定不存在");
    if (key && this.pending.has(key)) throw Error("复盘请求已在进行");
    const controller = new AbortController();
    if (key) this.pending.set(key, { id: hand.id, controller });
    try {
      const before = await this.replay(hand, hand.actions.slice(0, decision));
      const s = practiceObservation(p.root, before);
      if (s.actor !== chosen.actor) throw Error("原手行动方不匹配");
      const seat = practiceSeat(s.actor),
        own = before.holes[seat];
      controller.signal.throwIfAborted();
      let readout: StudyReadout = noReadout("approximate");
      if (
        p.root.study &&
        (p.switchedAt === undefined || decision < p.switchedAt)
      ) {
        try {
          if (!this.options.studies)
            throw new PracticeMiss("unavailable", "尚未接入研究库");
          const verified = await this.options.studies.load(
            p.root.study.studyId,
          );
          if (verified.rootHash !== p.rootHash)
            throw new PracticeMiss("mismatch", "研究条件已变更");
          controller.signal.throwIfAborted();
          readout = await this.options.studies.review(
            p.root,
            s,
            own,
            chosen,
            controller.signal,
          );
        } catch (error) {
          readout = noReadout(miss(error));
        }
      }
      controller.signal.throwIfAborted();
      const review = assessPractice({
        version: "practice-review/1",
        handId: hand.id,
        revision: hand.revision,
        decision,
        rootHash: p.rootHash,
        seat,
        hero: p.hero,
        combo: practicalCombo(own),
        board: [...s.board],
        potCbb: s.pot,
        stacksCbb: [s.stacks[0], s.stacks[1]],
        betsCbb: [s.bets[0], s.bets[1]],
        prefix: pricedActions(p.root, before.events),
        actual: actionPrice(s, chosen),
        study: p.root.study ?? null,
        guided: !!p.repeat,
        ...readout,
      });
      return teaching ? practiceTeachingSchema.parse(review) : review;
    } finally {
      if (key) this.pending.delete(key);
    }
  }
}
