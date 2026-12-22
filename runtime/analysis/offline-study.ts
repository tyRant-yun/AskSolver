import { remainingStacksFromCommitments } from "../../contracts/solver/remaining-stacks.ts";
import {
  studyChance,
  studyCombo,
  studyMeta,
  studyNode,
  studyRange,
  type StudyMeta,
  type StudyNode,
  type StudyRow,
} from "../../contracts/solver/offline-study.ts";
import type {
  ArchivedStudyView,
  OfflineTurnMenu,
  OfflineTurnView,
  OfflineTurnRow,
} from "../../contracts/solver/offline-turn-source.ts";
import type { TurnPath } from "../../contracts/solver/turn.ts";
import {
  readStudyConfig,
  StudyReader,
} from "../engines/offline-study-reader.ts";

import { StudyS1 } from "../engines/study-s1.ts";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
type Reader = Pick<StudyReader,"entry"|"request"|"close"|"available">;
type Book = { reader: Reader; meta: StudyMeta; root: StudyNode };
type Seat = 0 | 1;
const fault = (code: string) => Object.assign(Error(code), { code });

function assertNode(node: StudyNode, meta: StudyMeta, path: StudyNode["path"]) {
  const board = [
    ...meta.game.board,
    ...path.filter((x) => typeof x === "string"),
  ];
  if (
    node.gameId !== meta.gameId ||
    JSON.stringify(node.path) !== JSON.stringify(path) ||
    node.board.join("") !== board.join("")
  )
    throw fault("OFFLINE_ARCHIVE_INVALID");
}

function action(
  label: string,
  index: number,
  node: StudyNode,
): OfflineTurnMenu {
  const [verb, amount] = label.split(":");
  const kind =
    verb === "bet-to"
      ? "Bet"
      : verb === "raise-to"
        ? "Raise"
        : verb[0].toUpperCase() + verb.slice(1);
  return {
    index,
    action: amount ? kind + "(" + amount + ")" : kind,
    kind,
    card: null,
    sizeCbb: amount ? Number(amount) : -1,
    frequency: node.frequencies?.[index] ?? null,
  };
}

async function menu(
  book: Book,
  node: StudyNode,
  closed: number,
): Promise<OfflineTurnMenu[]> {
  if (node.kind !== "chance")
    return node.actions.map((label, i) => {
      const item = action(label, i, node);
      if (
        book.meta.spec &&
        item.sizeCbb > 0 &&
        item.sizeCbb + closed === book.meta.spec.stack
      )
        item.action = "AllIn(" + item.sizeCbb + ")";
      return item;
    });
  const result = await book.reader.request(studyChance, {
    op: "chance",
    path: node.path,
  });
  assertNode(result.node, book.meta, node.path);
  return result.cards.map(({ card, probability }, index) => ({
    card,
    index,
    kind: "Deal",
    action: "Deal",
    sizeCbb: -1,
    frequency: probability,
  }));
}

function projectRow(
  row: StudyRow,
  total: number,
  actor: boolean,
  width: number,
) {
  const live = row.jointMass > 0;
  if (
    (row.blocked && live) ||
    (live && row.ev === null) ||
    (actor &&
      live &&
      (row.strategy?.length !== width ||
        row.actionEv?.length !== width ||
        row.actionEv.some((v) => v === null))) ||
    (!actor && (row.strategy !== null || row.actionEv !== null))
  )
    throw fault("OFFLINE_ARCHIVE_INVALID");
  const availability: OfflineTurnRow["availability"] = row.blocked
    ? "dead"
    : !live
      ? "unreachable"
      : !actor && width
        ? "not-actor"
        : "available";
  return {
    combo: row.combo,
    hand: row.handClass,
    availability,
    ownReachWeight: row.reach,
    opponentMass: row.opponentMass,
    compatibleMass: row.jointMass,
    conditionalProbability: total > 0 ? row.jointMass / total : null,
    allocation: live ? row.strategy : null,
    storedStrategy: row.strategy,
    equity: row.eq,
    eqr: row.eqr,
    evBb: row.ev,
    actionEvBb:
      live && row.actionEv?.every((v) => v !== null) ? row.actionEv : null,
    bestEvBb: row.bestEvBb,
    actionLossBb: row.actionLossBb,
    strategyLossBb: row.strategyLossBb,
  };
}

// The workbench selects a menu index even at a chance node. Resolve each index
// against this archive's parent before passing the physical card to the reader.
async function navigate(book: Book, requested: string | null) {
  if (
    requested &&
    !/^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){0,23}$/.test(requested)
  )
    throw fault("INVALID_PATH");
  const path = requested ? requested.split(".").map(Number) : [];
  const { meta, reader } = book;
  let node = book.root;
  const publicPath: TurnPath = [],
    steps: OfflineTurnView["steps"] = [];
  const paid = meta.game.paidBb.map((v) => Math.round(100 * v));
  let closed = 0;
  let actionProduct: number | null = 1;
  for (const index of path) {
    const item = (await menu(book, node, closed))[index];
    if (!item) throw fault("INVALID_PATH");
    const probability = item.frequency ?? null;
    steps.push({
      actor: node.actor,
      action: item.kind,
      sizeCbb: item.sizeCbb,
      card: item.card,
      forced: node.actions.length === 1,
      allIn: item.action.startsWith("AllIn("),
      conditionalProbability: probability,
    });
    if (item.card) {
      publicPath.push({ kind: "deal", card: item.card });
      closed = Math.max(...paid);
    } else {
      publicPath.push({ kind: "action", index });
      actionProduct =
        probability === null || actionProduct === null
          ? null
          : actionProduct * probability;
      if (node.actor === null) throw fault("OFFLINE_ARCHIVE_INVALID");
      if (item.sizeCbb >= 0) paid[node.actor] = closed + item.sizeCbb;
      if (item.kind === "Call") paid[node.actor] = Math.max(...paid);
      if (item.kind === "Fold") paid.fill(Math.min(...paid));
    }
    const child = [...node.path, item.card ?? index];
    node = await reader.request(studyNode, { op: "node", path: child });
    assertNode(node, meta, child);
  }
  const stacksBb = meta.spec
    ? remainingStacksFromCommitments(meta.spec.stack, paid)
    : null;
  if (meta.spec && !stacksBb) throw fault("OFFLINE_ARCHIVE_INVALID");
  return {
    node,
    path,
    publicPath,
    steps,
    closed,
    stacksBb,
    investedBb: paid.map((v) => (v - closed) / 100),
    actionHistory: { actionProduct, fullProduct: node.absoluteReach },
  };
}

export class OfflineStudies {
  private readonly books = new Map<string, Book>();
  private readonly readers = new Set<Reader>();
  private loading?: Promise<void>;
  private skipped = 0;
  private closed = false;

  constructor(private readonly allowed: () => boolean) {}

  async savedCpu(solution:string,prefix:TurnPath) {
    await this.loading;
    const path=prefix.map(p=>p.kind==="deal"?p.card:p.index);
    for(const [key,{meta,reader}] of this.books){
      const source=meta.provenance;
      if(reader instanceof StudyS1 && source.solution===solution &&
        JSON.stringify(source.prefix)===JSON.stringify(path) && reader.available())
        return {key,manifestSha256:reader.entry.manifestSha256,nodes:source.nodes};
    }
  }

  async addCpu(archive: string, manifestSha256: string) {
    const key = "study-" + manifestSha256;
    const reader = new StudyS1({ archive, manifestSha256, label: "CPU" });
    const meta = await reader.request(studyMeta, { op: "meta" });
    const root = await reader.request(studyNode, { op: "node", path: [] });
    assertNode(root, meta, []);
    if (this.closed) throw fault("OFFLINE_ARCHIVE_INVALID");
    reader.entry.label =
      "CPU · " +
      root.board.join(" ") +
      " · " +
      (meta.provenance.rounds ?? 0) +
      " 轮 · " +
      manifestSha256.slice(0, 6);
    if (!this.books.has(key)) {
      this.readers.add(reader);
      this.books.set(key, { reader, meta, root });
    }
    return key;
  }

  registerCpu(folder: string) {
    if (!existsSync(folder)) return;
    const pending = this.loading;
    this.loading = (async () => {
      await pending;
      for (const f of readdirSync(folder, { withFileTypes: true })) {
        if (this.closed) return;
        if (!f.isFile() || !/^[0-9a-f]{64}\.rls$/.test(f.name)) continue;
        try {
          await this.addCpu(join(folder, f.name), f.name.slice(0, 64));
        } catch {
          this.skipped++;
          console.warn("Invalid CPU Study archive", f.name);
        }
      }
    })();
  }

  register(file: string) {
    if (this.closed || this.loading) throw fault("OFFLINE_ARCHIVE_INVALID");
    this.loading = this.install(file);
  }

  private async install(file: string) {
    let config;
    try {
      config = readStudyConfig(file);
    } catch {
      this.skipped++;
      console.warn("Invalid offline study configuration.");
      return;
    }
    for (const entry of config.archives) {
      if (this.closed) return;
      let reader;
      try {
        reader = new StudyReader(config, entry);
        this.readers.add(reader);
        await reader.start();
        const meta = await reader.request(studyMeta, { op: "meta" });
        const root = await reader.request(studyNode, { op: "node", path: [] });
        assertNode(root, meta, []);
        if (!this.closed)
          this.books.set("study-" + entry.manifestSha256, {
            reader,
            meta,
            root,
          });
      } catch {
        await reader?.close();
        this.skipped++;
        console.warn("Offline study registration failed.");
      }
    }
  }

  async catalog() {
    await this.loading;
    if (!this.allowed() || this.closed) return { entries: [], skipped: 0 };
    for (const [key, book] of this.books) {
      if (!book.reader.available()) {
        this.books.delete(key);
        this.skipped++;
        void book.reader.close();
      }
    }
    const entries = Array.from(this.books, ([key, { reader, meta, root }]) => ({
      key,
      profile: "solutions",
      label:
        (meta.nodeLock || meta.quality?.solution ? "锁定 · " : "") +
        reader.entry.label,
      hasNodeLock: Boolean(meta.nodeLock || meta.quality?.solution),
      board: root.board,
      gameId: meta.gameId,
      scope: meta.scope,
      mode: meta.mode,
      analysis: meta.analysis,
    }));
    return { entries, skipped: this.skipped };
  }

  async view(
    key: string,
    requested: string | null,
    seat: Seat | null,
    combo: string | null = null,
  ) {
    await this.loading;
    if (this.closed || !this.allowed()) throw fault("INFORMATION_RESTRICTED");
    const book = this.books.get(key);
    if (!book) throw fault("UNKNOWN_BOARD");
    if (combo !== null && !studyCombo.safeParse(combo).success)
      throw fault("INVALID_PATH");
    const { node, closed, ...position } = await navigate(book, requested);
    const player = seat ?? node.actor ?? 0;
    const report = await book.reader.request(studyRange, {
      op: "range",
      path: node.path,
      seat: player,
    });
    assertNode(report.node, book.meta, node.path);
    if (report.seat !== player) throw fault("OFFLINE_ARCHIVE_INVALID");
    const selected =
      combo === null
        ? report.rows
        : report.rows.filter(
            (r) =>
              r.combo === combo ||
              r.combo === combo.slice(2) + combo.slice(0, 2),
          );
    if (!selected.length) throw fault("HAND_NOT_FOUND");
    const projected = selected.map((row) =>
      projectRow(
        row,
        report.jointMass,
        player === node.actor,
        node.actions.length,
      ),
    );
    const rows =
      combo === null
        ? projected.filter((r) => r.availability !== "dead")
        : projected;
    const blockedRows = projected.filter((r) => r.availability === "dead");
    const moves = await menu(book, node, closed);
    if (this.closed || !this.allowed()) throw fault("INFORMATION_RESTRICTED");
    const { gameId, contextId, scope, mode, analysis, units, provenance } =
      book.meta;
    return {
      sourceKind: "offline-turn-policy/1",
      key,
      identity: book.reader.entry.manifestSha256,
      study: {
        gameId,
        contextId,
        scope,
        mode,
        analysis,
        units,
        provenance,
        nodeLock: book.meta.nodeLock ?? book.meta.quality?.solution,
        path: node.path,
        absoluteReach: node.absoluteReach,
        evBb: node.ev,
        equity: node.eq,
        eqr: node.eqr,
        actions: node.actions,
      },
      ...position,
      defaultPath: [],
      turnPath: null,
      publicBoard: node.board,
      potBb: node.potBb,
      kind: node.kind,
      actor: node.actor,
      player,
      menu: moves,
      rows,
      blockedRows,
      jointMass: report.jointMass,
      classes: report.classes,
      reachCombos: report.rows.filter((r) => r.jointMass > 0).length,
      canResolveRiver: false,
      fixedOopFirstCheck: false,
      usedNoSolver: true,
      nonterminalEv: "ARCHIVED",
    } satisfies ArchivedStudyView & {
      jointMass: number;
      classes: typeof report.classes;
    };
  }

  async equity(
    key: string,
    requested: string | null,
    seat: Seat,
    signal?: AbortSignal,
  ) {
    signal?.throwIfAborted();
    const start = performance.now();
    const {
      identity,
      path,
      publicBoard: board,
      rows,
      kind,
    } = await this.view(key, requested, seat);
    signal?.throwIfAborted();
    if (kind !== "decision") throw fault("EQUITY_UNSUPPORTED_POSITION");
    return {
      identity,
      key,
      path,
      board,
      player: seat,
      method: "exact-showdown-reached-range/1",
      results: rows
        .filter((r) => r.ownReachWeight > 0)
        .map(({ combo, equity }) => ({ combo, equity })),
      runouts: board.length === 3 ? 1176 : board.length === 4 ? 48 : 1,
      elapsedMs: performance.now() - start,
      cacheHit: false,
    };
  }

  async close() {
    this.closed = true;
    this.books.clear();
    await Promise.all([...this.readers].map((reader) => reader.close()));
    await this.loading;
  }
}
