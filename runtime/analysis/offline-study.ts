import { DisplayedActions, type DisplayBasis } from "./displayed-actions.ts";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { PolicyArchiveReader, type PolicyHost } from "../engines/policy-archive-reader.ts";
import type {RootAction} from "../../contracts/solver/policy-evaluation.ts";
import { remainingStacksFromCommitments } from "../../contracts/solver/remaining-stacks.ts";
import { archiveRaiseMenu } from "../../contracts/solver/raise-sizing.ts";
import type { LedgerFacts } from "../../contracts/research-ledger.ts";
import { projectLedgerFacts } from "./study-ledger.ts";
import {
  managedLockReference,
  studyChance,
  studyChanceMenu,
  legacyChanceMenu,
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
  OfflineEvBreakdown,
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
import { StudyStream, residentStudyFiles } from "../engines/study-stream.ts";
import { studyContribution } from "../engines/study-range-attribution.ts";
import type { StudyHost } from "../engines/resident-evaluation.ts";
import {
  closeSync,
  openSync,
  readSync,
  existsSync,
  readdirSync,
} from "node:fs";
import { dirname, join } from "node:path";
type Reader = Pick<StudyReader, "entry" | "request" | "close" | "available"> & Partial<Pick<StudyReader,"chanceMenu">>;
type Book = {
  readerRevision?: string;
  policyLock?:boolean; legacyLock?:boolean;
  trial?: boolean;
  recycleMarker?: string;
  reader: Reader;
  meta: StudyMeta;
  root: StudyNode;
};
type Seat = 0 | 1;
const fault = (code: string) => Object.assign(Error(code), { code });

const chanceReport = studyChance.extend({
  cards: studyNode.and(studyChance.shape.cards.element).array().min(1).max(49),
});
const contributions = z.object({
  totalEv: z.number(),
  nodeEv: z.number(),
  parts: z.array(studyContribution).min(1),
});

function readStrategyNode(reader:Reader,path:StudyNode["path"]){
  return reader instanceof StudyStream?reader.strategyNode(path):reader.request(studyNode,{op:"node",path});
}
function readStrategyRange(reader:Reader,path:StudyNode["path"],seat:Seat){
  return reader instanceof StudyStream?reader.strategyRange(path,seat):reader.request(studyRange,{op:"range",path,seat});
}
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


// Both workers must describe the very same authenticated public position.
function assertStoredNode(node: StudyNode, base?: StudyNode, values = false) {
  if (node.valueStatus !== (values ? undefined : "stored-deferred"))
    throw fault("OFFLINE_ARCHIVE_INVALID");
  if (base && (node.actor !== base.actor || node.kind !== base.kind ||
      node.potBb !== base.potBb || node.absoluteReach !== base.absoluteReach ||
      JSON.stringify(node.actions) !== JSON.stringify(base.actions) ||
      JSON.stringify(node.frequencies) !== JSON.stringify(base.frequencies)))
    throw fault("OFFLINE_ARCHIVE_INVALID");
}

export function studyActionMenuEntry(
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

function reportCapabilities({ reader, meta }: Book) {
  const stream = reader instanceof StudyStream;
  const physical = reader instanceof PolicyArchiveReader &&
    meta.scope === "complete-tree" && meta.sourceKind !== "locked-river-window/1";
  // A river root has no remaining deal. Strategy-only physical readers do
  // expose reach and frequencies. They never imply stored child values.
  return {
    chance: meta.game.board.length < 5 && (physical || stream || reader instanceof StudyS1),
    contributions: stream || (physical && reader.supportsAttribution()),
    evBreakdown: stream || (physical && reader.supportsAttribution()),
  };
}

// S1 keeps child summaries in its authenticated index, separate from the
// chance menu. Stream readers already supply each summary with its card.
async function indexedChance(reader: StudyS1, path: StudyNode["path"]) {
  const { node, cards } = await reader.request(studyChance, {
    op: "chance",
    path,
  });
  const children = await Promise.all(
    cards.map(async (deal) => {
      const child = await reader.request(studyNode, {
        op: "node",
        path: [...path, deal.card],
      });
      return { ...deal, ...child };
    }),
  );
  return { node, cards: children };
}

async function readChanceReport(book: Book, node: StudyNode, signal?:AbortSignal) {
  const { reader } = book;
  const report =
    reader instanceof StudyS1
      ? await indexedChance(reader, node.path)
      : reader instanceof StudyStream && book.root.valueStatus==="stored-deferred"
        ? await reader.storedValue(chanceReport,{op:"chance",path:node.path},signal)
        : await reader.request(chanceReport, { op: "chance", path: node.path });
  assertNode(report.node, book.meta, node.path);
  const stored = book.reader instanceof StudyStream && book.root.valueStatus === "stored-deferred";
  if (stored) assertStoredNode(report.node, node, true);
  signal?.throwIfAborted();
  const unique = new Set(report.cards.map((c) => c.card));
  const navigation = reader instanceof PolicyArchiveReader ? await readChanceMenu(book, node.path) : null;
  if (navigation && (navigation.absoluteReach !== node.absoluteReach ||
      report.node.absoluteReach !== node.absoluteReach || report.node.valueStatus !== "deferred"))
    throw fault("OFFLINE_ARCHIVE_INVALID");
  if (
    report.node.kind !== "chance" ||
    unique.size !== 52 - node.board.length ||
    unique.size !== report.cards.length
  )
    throw fault("OFFLINE_ARCHIVE_INVALID");
  return {
    cards: report.cards.map((child) => {
      const { card, probability, ev, eq, actions, frequencies } = child;
      assertNode(child, book.meta, [...node.path, card]);
      if (stored) assertStoredNode(child, undefined, true);
      if (navigation) {
        const menu = navigation.cards.find(item => item.card === card);
        if (!menu || child.valueStatus !== "deferred" ||
            (probability === null) !== (menu.probability === null) ||
            Math.abs((menu.probability ?? 0) - (probability ?? 0)) > 1e-10 ||
            Math.abs(child.absoluteReach - node.absoluteReach * (probability ?? 0)) > 1e-10 ||
            (frequencies && Math.abs(frequencies.reduce((sum, p) => sum+p, 0)-1) > 1e-7))
          throw fault("OFFLINE_ARCHIVE_INVALID");
      }
      return { card, probability, ev, eq, actions, frequencies };
    }),
  };
}

async function readChanceMenu(book: Book, path: StudyNode["path"]) {
  const reader = book.reader;
  const result = studyChanceMenu.parse(reader.chanceMenu
    ? await reader.chanceMenu(path)
    : legacyChanceMenu(await reader.request(studyChance,{op:"chance",path})));
  if (result.gameId !== book.meta.gameId ||
      JSON.stringify(result.path) !== JSON.stringify(path) ||
      JSON.stringify(result.board) !== JSON.stringify([...book.meta.game.board,...path.filter(s=>typeof s==="string")]))
    throw fault("OFFLINE_ARCHIVE_INVALID");
  return result;
}

async function menu(
  book: Book,
  node: StudyNode,
  closed: number,
): Promise<OfflineTurnMenu[]> {
  if (node.kind !== "chance")
    return node.actions.map((label, i) => {
      const item = studyActionMenuEntry(label, i, node);
      if (
        book.meta.spec &&
        item.sizeCbb > 0 &&
        item.sizeCbb + closed === book.meta.spec.stack
      )
        item.action = "AllIn(" + item.sizeCbb + ")";
      return item;
    });
  const result = await readChanceMenu(book,node.path);
  if (result.absoluteReach !== node.absoluteReach) throw fault("OFFLINE_ARCHIVE_INVALID");
  return result.cards.map(({ card, probability }, index) => ({
    card,
    index,
    kind: "Deal",
    action: "Deal",
    sizeCbb: -1,
    frequency: probability,
  }));
}

export function validatedRowAvailability(
  row: StudyRow,
  actor: boolean,
  width: number, deferred: boolean|"equity-only" = false,
): OfflineTurnRow["availability"] {
  const live = row.jointMass > 0;
  if (
    (row.blocked && live) ||
    (live && !deferred && row.ev === null) ||
    (deferred && (row.ev !== null || (deferred!=="equity-only"&&row.eq !== null) || row.actionEv !== null)) ||
    (actor &&
      live &&
      (row.strategy?.length !== width ||
        (!deferred && (row.actionEv?.length !== width || row.actionEv.some((v) => v === null))))) ||
    (!actor && (row.strategy !== null || row.actionEv !== null))
  )
    throw fault("OFFLINE_ARCHIVE_INVALID");
  return row.blocked
    ? "dead"
    : !live
      ? "unreachable"
      : !actor && width
        ? "not-actor"
        : "available";
}
function projectRow(
  row: StudyRow,
  total: number,
  actor: boolean,
  width: number, deferred: boolean|"equity-only" = false,
) {
  const availability = validatedRowAvailability(row, actor, width, deferred);
  const live = row.jointMass > 0;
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
export async function navigateOfflinePosition(book: Book, requested: string | null | StudyNode["path"], targetNode?: StudyNode) {
  const physical=Array.isArray(requested);
  if (!physical && requested &&
    !/^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){0,23}$/.test(requested))
    throw fault("INVALID_PATH");
  const requestedSteps = physical ? requested : requested ? requested.split(".").map(Number) : [];
  if(requestedSteps.length>96)throw fault("INVALID_PATH");
  const path:number[]=[];
  const { meta, reader } = book;
  let node = book.root;
  if(physical && targetNode && requestedSteps.length===0) {
    assertNode(targetNode,meta,[]);
    if(targetNode.kind!==node.kind || targetNode.actor!==node.actor || targetNode.potBb!==node.potBb ||
        JSON.stringify(targetNode.actions)!==JSON.stringify(node.actions))throw fault("OFFLINE_ARCHIVE_INVALID");
  }
  const publicPath: TurnPath = [],
    steps: OfflineTurnView["steps"] = [];
  const paid = meta.game.paidBb.map((v) => Math.round(100 * v));
  const raiseContext = () => {
    // A subtree may start mid-street without the previous raise count.
    if (meta.scope !== "complete-tree" || !node.actions.some((a) => a.startsWith("raise-to:"))) return {};
    const raiseMenu = archiveRaiseMenu(meta.spec, node.board.length, node.actor, steps);
    return raiseMenu ? { raiseMenu } : {};
  };
  let closed = 0;
  let actionProduct: number | null = 1;
  const history:LedgerFacts["history"]=[];
  const streetSpr=()=>{
    const stacks=meta.spec?remainingStacksFromCommitments(meta.spec.stack,paid):null;
    return node.kind==="decision" && node.potBb>0 && stacks ? Math.min(...stacks)/node.potBb:null;
  };
  let streetStartSpr=physical && paid.every(n=>n===0)?streetSpr():null;
  for (const [offset,step] of requestedSteps.entries()) {
    const options = await menu(book, node, closed);
    const index = !physical ? step as number :
      node.kind === "chance" && typeof step === "string" ? options.findIndex(option=>option.card===step) :
      node.kind === "decision" && typeof step === "number" ? step : -1;
    const item = options[index];
    if (!item) throw fault("INVALID_PATH");
    path.push(index);
    if(physical) {
      if(item.card) history.push({kind:"deal",card:item.card});
      else {
        if(node.actor===null || !node.actions[index])throw fault("OFFLINE_ARCHIVE_INVALID");
        history.push({kind:"action",actor:node.actor,action:node.actions[index],index});
      }
    }
    const probability = item.frequency ?? null;
    steps.push({
      // Already authenticated during traversal. Return only the parent menu,
      // never all private rows or a reconstructed guess about legal bets.
      ...(node.kind === "decision" && node.actor !== null
        ? {
            decision: {
              actor: node.actor,
              actions: options.map((option) => option.action),
              potBb: node.potBb,
              investedBb: paid.map((value) => (value - closed) / 100),
              ...raiseContext(),
            },
          }
        : {}),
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
    node = targetNode && offset===requestedSteps.length-1 ? targetNode :
      await readStrategyNode(reader,child);
    assertNode(node, meta, child);
    if(physical && item.card)streetStartSpr=streetSpr();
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
    ...raiseContext(),
    actionHistory: { actionProduct, fullProduct: node.absoluteReach },
    ...(physical ? {ledger:projectLedgerFacts({
      node, rootPotBb:book.root.potBb, initialPaidBb:meta.game.paidBb, paidCbb:paid,
      closedCbb:closed, stacksBb, streetStartSpr, history,
      menu:node.actions.map((label,index)=>studyActionMenuEntry(label,index,node)),
    })}:{}),
  };
}

export class OfflineStudies {
  private readonly displayed = new DisplayedActions();
  private displayedBook(studyId:string) {
    const book=this.books.get("study-"+studyId);
    if (this.closed || !this.allowed() || !book?.reader.available() ||
        book.reader.entry.manifestSha256!==studyId || (book.recycleMarker && existsSync(book.recycleMarker))) return;
    return book;
  }
  displayedReady(studyId:string, node:Pick<StudyNode,"gameId"|"actor"|"board"|"path"|"actions">, seat:Seat, row:DisplayBasis) {
    const book=this.displayedBook(studyId);
    return !!book && this.displayed.matches(book,studyId,node,seat,row);
  }
  displayedEv(studyId:string, path:StudyNode["path"], seat:Seat, combo:string) {
    const book=this.displayedBook(studyId);
    return book && this.displayed.get(book,studyId,path,seat,combo);
  }
  private readonly books = new Map<string, Book>();
  private readonly readers = new Set<Reader>();
  private readonly policyAttaches=new Map<string,Promise<string>>();
  private loading?: Promise<void>;
  private skipped = 0;
  private closed = false;

  constructor(private readonly allowed: () => boolean) {}
  private host?: StudyHost;
  get streamHost() {
    return this.host;
  }

  async addGpu(dir: string) {
    if (!this.host || this.closed) return;
    const files = residentStudyFiles(dir);
    return this.addArchive(
      files.archive,
      files.receipt.manifestSha256,
      "GPU",
      files,
    );
  }

  registerStreams(host: StudyHost, folder: string) {
    this.host = host;
    const pending = this.loading;
    this.loading = (async () => {
      await pending;
      if (!existsSync(folder)) return;
      for (const f of readdirSync(folder, { withFileTypes: true })) {
        if (this.closed) return;
        const dir = join(folder, f.name);
        if (!f.isDirectory() || !existsSync(join(dir, "values.json"))) continue;
        try {
          await this.addGpu(dir);
        } catch {
          this.skipped++;
          console.warn("Invalid GPU Study archive", f.name);
        }
      }
    })();
  }

  async savedCpu(solution: string, prefix: TurnPath) {
    await this.loading;
    const path = prefix.map((p) => (p.kind === "deal" ? p.card : p.index));
    for (const [key, { meta, reader }] of this.books) {
      const source = meta.provenance;
      if (
        (reader instanceof StudyS1 || reader instanceof StudyStream) &&
        source.solution === solution &&
        JSON.stringify(source.prefix) === JSON.stringify(path) &&
        reader.available()
      )
        return {
          key,
          manifestSha256: reader.entry.manifestSha256,
          nodes: source.nodes,
          format: reader instanceof StudyStream ? "S2" : "S1",
        };
    }
  }

  async addCpu(archive: string, manifestSha256: string) {
    return this.addArchive(archive, manifestSha256, "CPU");
  }
  async hasArchive(key: string) {
    await this.loading;
    const book = this.books.get(key);
    return (
      !!book &&
      !book.trial &&
      !(book.recycleMarker && existsSync(book.recycleMarker)) &&
      book.reader.available()
    );
  }
  async trial(
    entry: { archive: string; digest: string; label: string; analysisProfile?: "fixed-policy-lazy/1" },
    host: StudyHost & { compact: true; policyHost?:PolicyHost;legacyLock?:boolean; readers?:PolicyHost["readers"]; valueCache?:PolicyHost["valueCache"] },
  ) {
    const key = "study-" + entry.digest;
    const old = this.books.get(key);
    if (old?.reader.entry.archive === entry.archive && old.reader.available()) {
      old.reader.entry.label = entry.label;
      return key;
    }
    if(entry.analysisProfile==="fixed-policy-lazy/1"){
      if(!host.policyHost||this.closed)throw fault("POLICY_ARCHIVE_NOT_ENABLED");
      const existing=this.policyAttaches.get(key);if(existing)return existing;
      // Only the managed navigation path may consume a prepared reader.
      // Publication verification and Node Lock share the unmodified policyHost.
      const policyHost={...host.policyHost, readers:host.readers, valueCache:host.valueCache};
      const opening=(async()=>{
        const reader=await PolicyArchiveReader.open(policyHost,{archive:entry.archive,manifestSha256:entry.digest,label:entry.label});
        try{
          const root=await reader.node([]);
          assertNode(root,reader.meta,[]);
          if(this.closed)throw fault("OFFLINE_ARCHIVE_INVALID");
          const prior=this.books.get(key);
          if(prior){this.readers.delete(prior.reader);await prior.reader.close();}
          this.readers.add(reader);
          this.books.set(key,{reader,meta:reader.meta,root,trial:true,policyLock:!!policyHost.policyWindow,legacyLock:!!host.legacyLock});
          return key;
        }catch(e){await reader.close();throw e;}
      })();
      this.policyAttaches.set(key,opening);
      try{return await opening;}finally{if(this.policyAttaches.get(key)===opening)this.policyAttaches.delete(key);}
    }
    return this.addArchive(
      entry.archive,
      entry.digest,
      entry.label,
      undefined,
      host,
    );
  }
  /** Internal preverified external mount: caller owns full integrity receipt
   *  and trusted Core host. No user-facing route accepts arbitrary local paths. */
  async mountPreverifiedPolicy(entry:{archive:string;digest:string;label:string;policySha256:string;nodes:number;sourceManifestSha256:string},host:PolicyHost){
    const id="study-"+entry.digest;
    if(this.books.has(id))throw fault("OFFLINE_ARCHIVE_INVALID");
    const key=await this.trial({...entry,analysisProfile:"fixed-policy-lazy/1"},{...host,policyHost:host});
    const book=this.books.get(key);
    if(!book||!(book.reader instanceof PolicyArchiveReader))throw fault("OFFLINE_ARCHIVE_INVALID");
    if(book.reader.meta.sourceKind==="locked-river-window/1"){this.books.delete(key);this.readers.delete(book.reader);await book.reader.close();throw fault("POLICY_ARCHIVE_NOT_ENABLED");}
    const p=book.reader.meta.provenance;
    if(p.policySha256!==entry.policySha256||p.nodes!==entry.nodes||p.sourceManifestSha256!==entry.sourceManifestSha256){
      this.books.delete(key);this.readers.delete(book.reader);await book.reader.close();
      throw fault("OFFLINE_ARCHIVE_INVALID");
    }
    book.trial=false;return key;
  }
  private async addArchive(
    archive: string,
    manifestSha256: string,
    label: string,
    gpu?: ReturnType<typeof residentStudyFiles>,
    trialHost?: StudyHost & { compact: true;legacyLock?:boolean },
  ) {
    const key = "study-" + manifestSha256;
    const existing = this.books.get(key);
    if (
      existing?.reader.entry.archive === archive &&
      existing.reader.available()
    )
      return key;
    const entry = { archive, manifestSha256, label };
    const fd = openSync(archive, "r"),
      magic = Buffer.alloc(8);
    try {
      readSync(fd, magic, 0, 8, 0);
    } finally {
      closeSync(fd);
    }
    const stream =
      magic.toString() === "RLSTREAM" ||
      ((trialHost || gpu) && magic.toString() === "RLSTUDY3");
    const host = trialHost ?? this.host;
    if ((gpu && !stream) || (stream && !host))
      throw fault("OFFLINE_ARCHIVE_INVALID");
    const reader = stream ? new StudyStream(host!, entry) : new StudyS1(entry);
    try {
      const meta = await reader.request(studyMeta, { op: "meta" });
      if (
        stream &&
        (meta.scope !== "complete-tree" ||
          meta.analysis !== "riverline-policy-evaluation/2")
      )
        throw fault("OFFLINE_ARCHIVE_INVALID");
      if (
        gpu &&
        (meta.gameId !== gpu.receipt.gameId ||
          meta.provenance.nodes !== gpu.policy.publicNodes ||
          meta.provenance.manifestSha256 !== gpu.policy.manifestSha256 ||
          meta.provenance.inputSha256 !== gpu.policy.inputSha256 ||
          meta.provenance.algorithm !== gpu.policy.algorithm ||
          meta.provenance.rounds !== gpu.policy.gpu.rounds)
      )
        throw fault("OFFLINE_ARCHIVE_INVALID");
      const root = await readStrategyNode(reader,[]);
      assertNode(root, meta, []);
      if (this.closed) throw fault("OFFLINE_ARCHIVE_INVALID");
      reader.entry.label = trialHost
        ? label
        : label +
          (stream ? " · 整树 · " : " · 子树 · ") +
          root.board.join(" ") +
          " · " +
          (meta.provenance.rounds ?? 0) +
          " 轮 · " +
          manifestSha256.slice(0, 6);
      const prior = this.books.get(key);
      if (prior) {
        this.readers.delete(prior.reader);
        await prior.reader.close();
      }
      this.readers.add(reader);
      this.books.set(key, {
        reader,
        meta,
        root,
        trial: !!trialHost,
        legacyLock:trialHost?.legacyLock,
        recycleMarker: gpu
          ? join(dirname(archive), "recycled.json")
          : undefined,
      });
      return key;
    } catch (err) {
      await reader.close();
      throw err;
    } finally {
      // Catalog scans should release immediately. A managed archive is attached
      // on demand just before its first query, so reuse the authenticated reader
      // until StudyStream's existing idle timeout rather than starting it twice.
      if (reader instanceof StudyStream && !trialHost) await reader.release();
    }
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

  /** Physical paths from the Study contract, never UI menu indices at chance nodes. */
  /** Convert physical card steps using this archive's authenticated chance menu. */
  async researchIndices(studyId: string, path: StudyNode["path"]) {
    const book = this.books.get("study-" + studyId);
    if (!book || !this.allowed() || this.closed || !book.reader.available() ||
        (book.recycleMarker && existsSync(book.recycleMarker))) throw fault("INFORMATION_RESTRICTED");
    if (path.length > 24) throw fault("INVALID_PATH");
    const result: number[] = [];
    for (const step of path) {
      if (typeof step === "number") result.push(step);
      else {
        const prefix = path.slice(0, result.length);
        const response = await readChanceMenu(book,prefix);
        const index=response.cards.findIndex(c => c.card === step);
        if(index<0) throw fault("INVALID_PATH");
        result.push(index);
      }
    }
    if (!book.reader.available() || (book.recycleMarker && existsSync(book.recycleMarker)))
      throw fault("UNKNOWN_BOARD");
    return result.join(".");
  }

  async research(studyId:string, path:StudyNode["path"], seat?:Seat, includeLedger=false, includeValues=false, valueSignal?:AbortSignal) {
    await this.loading;
    const book = this.books.get("study-" + studyId);
    const check = () => {
      if (!this.allowed() || this.closed) throw fault("INFORMATION_RESTRICTED");
      if (!book || !book.reader.available() ||
          (book.recycleMarker && existsSync(book.recycleMarker))) throw fault("UNKNOWN_BOARD");
    };
    check();
    if (!book) throw fault("UNKNOWN_BOARD");
    const {reader, meta, root} = book;
    // Reject impossible first edges before sending them to a persistent reader.
    // A worker-side request error would otherwise discard the warm session.
    const first = path[0];
    if (first !== undefined && (root.kind === "terminal" ||
        (root.kind === "decision" && (typeof first !== "number" || first >= root.actions.length)) ||
        (root.kind === "chance" && (typeof first !== "string" || root.board.includes(first)))))
      throw fault("INVALID_PATH");
    const lazy=reader instanceof PolicyArchiveReader;
    const stored=reader instanceof StudyStream&&root.valueStatus==="stored-deferred";
    const base=lazy&&includeValues?(path.length===0?root:await reader.request(studyNode,{op:"node",path})):undefined;
    const evaluated=lazy&&includeValues?await reader.metricRange(path,seat??base?.actor??0,valueSignal):undefined;
    const report=seat===undefined?undefined:evaluated??(stored&&includeValues?
      await reader.storedValue(studyRange,{op:"range",path,seat},valueSignal):
      await readStrategyRange(reader,path,seat));
    const node=evaluated?.node??report?.node??(stored&&includeValues?
      await reader.storedValue(studyNode,{op:"node",path},valueSignal):
      path.length===0?root:await readStrategyNode(reader,path));
    assertNode(node, meta, path);
    if (stored) assertStoredNode(node, undefined, includeValues);
    if (report && report.seat !== seat) throw fault("OFFLINE_ARCHIVE_INVALID");
    const ledger = includeLedger ? (await navigateOfflinePosition(book,path,node)).ledger : undefined;
    check();
    return {node, meta, report, managed:!!book.trial, rootPotBb:root.potBb, ledger,
      valueStatus:lazy?(evaluated?"ready" as const:"deferred" as const):stored&&!includeValues?"stored-deferred" as const:undefined,
      evaluation:evaluated?.evaluation};
  }

  // Capability discovery is scoped to a currently available complete physical
  // policy archive and verified hybrid host, not mere method availability.
  async reportCapabilities(studyId: string) {
    await this.loading;
    if (this.closed || !this.allowed()) throw fault("INFORMATION_RESTRICTED");
    const book = this.books.get("study-"+studyId);
    if (!book || !book.reader.available() || (book.recycleMarker && existsSync(book.recycleMarker)))
      throw fault("UNKNOWN_BOARD");
    return reportCapabilities(book);
  }

  async hasFixedPolicyEquity(studyId?:string):Promise<boolean>{
    await this.loading;
    if(this.closed||!this.allowed())return false;
    const valid=(book:Book|undefined)=>!!book&&book.reader.available()&&!(book.recycleMarker&&existsSync(book.recycleMarker))&&book.reader instanceof PolicyArchiveReader&&book.reader.supportsHybrid();
    return studyId===undefined?[...this.books.values()].some(book=>!book.trial&&valid(book)):valid(this.books.get("study-"+studyId));
  }
  async researchEquity(studyId:string,path:StudyNode["path"],seat:Seat,signal?:AbortSignal){
    await this.loading;
    const book=this.books.get("study-"+studyId);
    if(this.closed||!this.allowed())throw fault("INFORMATION_RESTRICTED");
    if(!book||!book.reader.available()||(book.recycleMarker&&existsSync(book.recycleMarker)))throw fault("UNKNOWN_BOARD");
    if(!(book.reader instanceof PolicyArchiveReader)||!book.reader.supportsHybrid())throw fault("POLICY_EQUITY_UNAVAILABLE");
    // Authenticate the physical node on the independent strategy lane before subscribing.
    const known=await book.reader.node(path);assertNode(known,book.meta,path);
    const result=await book.reader.equityRange(path,seat,signal).catch(e=>{if((e as {code?:string}).code==="POLICY_VALUE_UNAVAILABLE")throw fault("POLICY_EQUITY_UNAVAILABLE");throw e;});
    assertNode(result.node,book.meta,path);
    if(this.closed||!this.allowed()||!book.reader.available()||(book.recycleMarker&&existsSync(book.recycleMarker)))throw fault("INFORMATION_RESTRICTED");
    return result;
  }
  async policyEvaluation(studyId:string,action:RootAction){
    await this.loading;
    const book=this.books.get("study-"+studyId);
    if(this.closed||!this.allowed())throw fault("INFORMATION_RESTRICTED");
    if(!book||!book.reader.available()||(book.recycleMarker&&existsSync(book.recycleMarker)))throw fault("UNKNOWN_BOARD");
    if(!(book.reader instanceof PolicyArchiveReader)||!book.reader.supportsHybrid())throw fault("POLICY_VALUE_UNAVAILABLE");
    const state=await book.reader.rootEvaluation(action);
    if(this.closed||!this.allowed()||!book.reader.available()||(book.recycleMarker&&existsSync(book.recycleMarker)))throw fault("INFORMATION_RESTRICTED");
    return state;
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
    const entries = Array.from(
      [...this.books].filter(
        ([, book]) =>
          !book.trial &&
          !(book.recycleMarker && existsSync(book.recycleMarker)),
      ),
      ([key, { reader, meta, root }]) => ({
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
        sourcePolicy: meta.provenance.manifestSha256,
      }),
    );
    return { entries, skipped: this.skipped };
  }

  async view(
    key: string,
    requested: string | null,
    seat: Seat | null,
    combo: string | null = null,
    metricSignal?:AbortSignal,
    equityOnly=false,
  ) {
    await this.loading;
    if (this.closed || !this.allowed()) throw fault("INFORMATION_RESTRICTED");
    const book = this.books.get(key);
    if (!book || (book.recycleMarker && existsSync(book.recycleMarker)))
      throw fault("UNKNOWN_BOARD");
    if (combo !== null && !studyCombo.safeParse(combo).success)
      throw fault("INVALID_PATH");
    metricSignal?.throwIfAborted();
    const { node: base, closed, ...position } = await navigateOfflinePosition(book, requested);
    metricSignal?.throwIfAborted();
    if (equityOnly && base.kind !== "decision") throw fault("EQUITY_UNSUPPORTED_POSITION");
    const player = seat ?? base.actor ?? 0;
    const reader=book.reader; const lazy=reader instanceof PolicyArchiveReader;
    const stored=reader instanceof StudyStream&&book.root.valueStatus==="stored-deferred";
    if((metricSignal&&!lazy&&!stored)||(equityOnly&&(!lazy||!reader.supportsHybrid())))throw fault("INVALID_PATH");
    const evaluated = lazy && metricSignal
      ? equityOnly?await reader.equityRange(base.path,player,metricSignal):await reader.metricRange(base.path,player,metricSignal)
      : undefined;
    const report = evaluated??(stored&&metricSignal?
      await reader.storedValue(studyRange,{op:"range",path:base.path,seat:player},metricSignal):
      await readStrategyRange(reader,base.path,player));
    const node=report.node;
    if(node.actor!==base.actor||node.kind!==base.kind||node.potBb!==base.potBb||node.absoluteReach!==base.absoluteReach||JSON.stringify(node.actions)!==JSON.stringify(base.actions)||JSON.stringify(node.frequencies)!==JSON.stringify(base.frequencies))throw fault('OFFLINE_ARCHIVE_INVALID');
    const deferred=(lazy||stored)&&!metricSignal;
    assertNode(report.node, book.meta, base.path);
    if (stored) assertStoredNode(node, base, !!metricSignal);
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
        node.actions.length, equityOnly?"equity-only":deferred,
      ),
    );
    const rows =
      combo === null
        ? projected.filter((r) => r.availability !== "dead")
        : projected;
    const blockedRows = projected.filter((r) => r.availability === "dead");
    const moves = await menu(book, node, closed);
    metricSignal?.throwIfAborted();
    if (this.closed || !this.allowed()) throw fault("INFORMATION_RESTRICTED");
    if (this.books.get(key) !== book || !reader.available() || (book.recycleMarker && existsSync(book.recycleMarker)))
      throw fault("OFFLINE_ARCHIVE_INVALID");
    if (evaluated && !equityOnly && evaluated.evaluation.archiveSha256 === book.reader.entry.manifestSha256)
      this.displayed.remember(book,node,player,evaluated.evaluation,rows);
    const capabilities = reportCapabilities(book);
    const { gameId, contextId, scope, mode, analysis, units, provenance } =
      book.meta;
    return {
      sourceKind: "offline-turn-policy/1",
      key,
      identity: book.reader.entry.manifestSha256,
      study: {
        readerRevision: book.readerRevision ??= randomUUID(),
        rootPotBb: book.root.potBb,
        reports: capabilities.chance || capabilities.evBreakdown || capabilities.contributions,
        reportCapabilities: capabilities,
        compactPosition: !!book.trial,
        lockReference: managedLockReference(book.meta,!!book.trial,node.board,!!book.policyLock,lazy?false:book.legacyLock??true),
        ...(lazy?{...(reader.supportsHybrid()?{policyEvaluationProtocol:"fixed-policy-hybrid/1" as const}:{}),policyLayout:book.meta.sourceKind==="locked-river-window/1"?"policy-explicit-river-window/1" as const:"policy-lossless-1" as const}:{}),
        ...(lazy?{valueStatus:deferred?"deferred" as const:equityOnly?"equity-ready" as const:"ready" as const,profile:"fixed-policy-lazy/1" as const,evaluation:evaluated?.evaluation}:
          stored?{valueStatus:deferred?"stored-deferred" as const:"stored-ready" as const,profile:"stored-values/1" as const}:{}),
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

  async report(
    key: string,
    requested: string | null,
    op: string | null,
    seat: Seat | null,
    combo: string | null,
    signal?: AbortSignal,
  ) {
    await this.loading;
    if (this.closed || !this.allowed()) throw fault("INFORMATION_RESTRICTED");
    const book = this.books.get(key);
    if (!book || (book.recycleMarker && existsSync(book.recycleMarker)))
      throw fault("UNKNOWN_BOARD");
    const { reader } = book;
    const caps = reportCapabilities(book);
    const supported = op === "chance" ? caps.chance :
      op === "ev-breakdown" ? caps.evBreakdown :
      (op === "contributions" || op === "range-contributions") && caps.contributions;
    if (!supported) throw fault("INVALID_PATH");
    signal?.throwIfAborted();
    const position=await navigateOfflinePosition(book,requested);
    const {path}=position;
    const node=reader instanceof StudyStream&&position.node.valueStatus==="stored-deferred"&&op!=="chance"?
      await reader.storedValue(studyNode,{op:"node",path:position.node.path},signal):position.node;
    assertNode(node, book.meta, position.node.path);
    if (position.node.valueStatus === "stored-deferred" && op !== "chance")
      assertStoredNode(node, position.node, true);
    let result:
      | Awaited<ReturnType<typeof readChanceReport>>
      | OfflineEvBreakdown
      | z.infer<typeof contributions>;
    if (op === "chance") {
      if (node.kind !== "chance" || seat !== null || combo !== null)
        throw fault("INVALID_PATH");
      result = await readChanceReport(book, node,signal);
    } else if (reader instanceof PolicyArchiveReader) {
      if (!op || node.kind!=="decision" || node.board.length<4 || seat===null || seat!==node.actor ||
          !node.frequencies || (op==="contributions" ? !studyCombo.safeParse(combo).success : combo!==null))
        throw fault("INVALID_PATH");
      result=await reader.attribution(node.path,seat,op,combo,signal);
    } else {
      if (
        !(reader instanceof StudyStream) ||
        node.kind !== "decision" ||
        node.board.length < 4 ||
        seat === null ||
        seat !== node.actor
      )
        throw fault("INVALID_PATH");
      if (op === "ev-breakdown") {
        const nodeEv = node.ev[seat];
        if (combo !== null || nodeEv === null) throw fault("INVALID_PATH");
        const breakdown = await reader.evBreakdown(node.path, seat, signal);
        assertNode(breakdown.node, book.meta, node.path);
        if (breakdown.node.actor !== seat ||
            breakdown.node.actions.join() !== node.actions.join())
          throw fault("OFFLINE_ARCHIVE_INVALID");
        if ("error" in breakdown.result)
          throw fault(breakdown.result.error === "limit"
            ? "EV_BREAKDOWN_LIMIT"
            : "OFFLINE_ARCHIVE_INVALID");
        const rows = breakdown.result.rows.flatMap((row) => {
          if (row.coverage !== "available") return [];
          const { combo, reach, probabilities, contributions, totalEv } = row;
          return [{ combo, reach, probabilities, contributions, totalEv }];
        });
        const mass = rows.reduce((sum, row) => sum + row.reach, 0);
        const expectedEv = rows.reduce((sum, row) => sum + row.reach * row.totalEv, 0);
        if (Math.abs(mass - 1) > 1e-7 ||
            Math.abs(expectedEv - nodeEv) > 0.001 + Math.abs(nodeEv) * 1e-5)
          throw fault("OFFLINE_ARCHIVE_INVALID");
        result = { rows, nodeEv };
      } else if (op === "range-contributions") {
        if (combo !== null || !node.frequencies || node.ev[seat] === null)
          throw fault("INVALID_PATH");
        const range = await reader.rangeAttribution(node.path, seat, signal);
        assertNode(range.node, book.meta, node.path);
        if (range.node.actor !== seat || range.node.actions.join() !== node.actions.join())
          throw fault("OFFLINE_ARCHIVE_INVALID");
        const totalEv = range.parts.reduce((sum, part) => sum + part.ev, 0);
        const nodeEv = node.ev[seat];
        const actionMass = node.actions.map((_, index) =>
          range.parts.filter((part) => part.action === index)
            .reduce((sum, part) => sum + part.probability, 0));
        if (Math.abs(totalEv - nodeEv) > 0.001 + Math.abs(nodeEv) * 1e-5 ||
            actionMass.some((mass, index) => Math.abs(mass - node.frequencies![index]) > 1e-7))
          throw fault("OFFLINE_ARCHIVE_INVALID");
        result = { parts: range.parts, totalEv, nodeEv };
      } else {
        if (op !== "contributions" || !combo || !studyCombo.safeParse(combo).success)
          throw fault("INVALID_PATH");
        result = book.root.valueStatus === "stored-deferred"
          ? await reader.storedValue(contributions,{op,path:node.path,seat,combo},signal)
          : await reader.request(contributions, { op, path: node.path, seat, combo });
      }
      if ("parts" in result && result.parts.some((part) => part.action >= node.actions.length))
        throw fault("OFFLINE_ARCHIVE_INVALID");
    }
    signal?.throwIfAborted();
    if (this.closed || !this.allowed()) throw fault("INFORMATION_RESTRICTED");
    if (book !== this.books.get(key) || !reader.available() || (book.recycleMarker && existsSync(book.recycleMarker)))
      throw fault("OFFLINE_ARCHIVE_INVALID");
    return { key, path: path.join("."), seat, combo, ...result };
  }

  async equity(
    key: string,
    requested: string | null,
    seat: Seat,
    signal?: AbortSignal,
  ) {
    signal?.throwIfAborted();
    const start = performance.now();
    await this.loading;
    const book = this.books.get(key);
    const reader = book?.reader;
    // The public showdown route also serves callers outside the React workbench.
    // Hybrid equity is independent of EV, its workspace and the root schedule.
    const lazy = reader instanceof PolicyArchiveReader;
    const stored = reader instanceof StudyStream && book?.root.valueStatus === "stored-deferred";
    const request = lazy || stored ? signal ?? new AbortController().signal : undefined;
    const {
      identity,
      path,
      publicBoard: board,
      rows,
      kind,
    } = await this.view(key, requested, seat, null, request, lazy && reader.supportsHybrid());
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
    await Promise.allSettled([...this.policyAttaches.values()]);
    await this.loading;
  }
}
