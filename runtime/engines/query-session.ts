import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { nativeEnginePath } from "./native-distribution.ts";
import { z } from "zod";
import { solverModel } from "../../contracts/solver/model-capabilities.ts";
import {
  turnNodeSchema,
  turnPathSchema,
  type TurnPath,
} from "../../contracts/solver/turn.ts";
import { validateNode } from "../analysis/native-node.ts";
import { hash } from "../store.ts";
import type { PagedTurnContext } from "./turn-page-access.ts";
import { hasEngineSearch } from "./search-budget.ts";
import componentLock from "../../components.lock.json";

/** Capability follows the reviewed product snapshot, never an incidental local binary. */
export const hasPinnedQuerySession = () =>
  componentLock.components.solver.files.some((file) =>
    file.productPath.endsWith("/src/bin/query-session.rs"),
  );

const RESERVE = 32 * 1024 ** 2;
const floats = z.array(z.number().finite()).max(1176);
const completeNodeSchema = turnNodeSchema
  .extend({
    privateCards: z.tuple([
      z.array(z.string()).max(1176),
      z.array(z.string()).max(1176),
    ]),
    weights: z.tuple([floats, floats]),
    compatibleWeights: z.tuple([floats, floats]),
    equity: z.tuple([floats, floats]),
    ev: z.tuple([floats, floats]),
    actions: z.array(z.string()).max(130),
    strategy: z.array(z.number().finite().min(0).max(1.000001)).max(1176 * 130),
    actionEv: z.array(z.number().finite()).max(1176 * 130),
    chanceCards: z.array(turnNodeSchema.shape.chanceCards.element).max(49),
  })
  .strict();
export type CompleteTurnNode = z.infer<typeof completeNodeSchema>;
export type QueryDeadline = { deadlineAtUnixMs: number; signal: AbortSignal };
const envelope = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), result: z.unknown() }).strict(),
  z.object({ ok: z.literal(false), error: z.string() }).strict(),
]);

/** One bounded request in flight. Timeout/abort invalidates the entire process. */
export class QuerySessionTransport {
  private child: ChildProcessWithoutNullStreams;
  private pending?: {
    resolve: (value: unknown) => void;
    reject: (error: Error) => void;
  };
  private buffer = Buffer.alloc(0);
  private failure?: Error;
  readonly closed: Promise<void>;
  constructor(
    budgetBytes: number,
    executable = nativeEnginePath("query"),
    args = [String(budgetBytes)],
  ) {
    this.child = spawn(executable, args, {
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.closed = new Promise((resolve) =>
      this.child.once("close", () => {
        this.invalidate(Error("UNSUPPORTED_INPUT: query process exited"));
        resolve();
      }),
    );
    this.child.once("error", (e) => this.invalidate(e));
    this.child.stdin.on("error", (e) => this.invalidate(e));
    // Drain diagnostics without keeping unbounded output or exposing native paths.
    this.child.stderr.on("data", () => {});
    this.child.stdout.on("data", (chunk: Buffer) => {
      if (this.failure) return;
      this.buffer = Buffer.concat([this.buffer, chunk]);
      if (this.buffer.length > 16 * 1024 ** 2)
        return this.invalidate(
          Error("ARTIFACT_INCOMPLETE: query frame exceeds 16MiB"),
        );
      const newline = this.buffer.indexOf(10);
      if (newline < 0) return;
      try {
        if (!this.pending || newline !== this.buffer.length - 1)
          throw Error("ARTIFACT_INCOMPLETE: unexpected query frame");
        const response = envelope.parse(
          JSON.parse(this.buffer.subarray(0, newline).toString("utf8")),
        );
        this.buffer = Buffer.alloc(0);
        const pending = this.pending;
        this.pending = undefined;
        if (response.ok) pending.resolve(response.result);
        else pending.reject(Error(`UNSUPPORTED_INPUT: ${response.error}`));
      } catch (e) {
        this.invalidate(e instanceof Error ? e : Error(String(e)));
      }
    });
  }
  private invalidate(error: Error) {
    this.failure ??= error;
    this.pending?.reject(this.failure);
    this.pending = undefined;
    this.child.kill();
  }
  async call(
    request: object,
    timeoutMs: number,
    signal?: AbortSignal,
  ): Promise<unknown> {
    if (this.failure) throw this.failure;
    if (this.pending)
      throw Error("RESOURCE_LIMIT: concurrent query cursor access");
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || signal?.aborted)
      throw Error("BUDGET_EXHAUSTED: native query deadline");
    const frame = Buffer.from(JSON.stringify(request) + "\n");
    if (frame.length > 65536)
      throw Error("VALIDATION_ERROR: query request exceeds 64KiB");
    const abort = () =>
      this.invalidate(Error("BUDGET_EXHAUSTED: native query cancelled"));
    const timer = setTimeout(
      () => this.invalidate(Error("BUDGET_EXHAUSTED: native query deadline")),
      timeoutMs,
    );
    signal?.addEventListener("abort", abort, { once: true });
    try {
      return await new Promise<unknown>((resolve, reject) => {
        this.pending = { resolve, reject };
        this.child.stdin.write(frame, (error) => {
          if (error) this.invalidate(error);
        });
      });
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
    }
  }
  close() {
    this.invalidate(Error("BUDGET_EXHAUSTED: query session closed"));
    return this.closed;
  }
}

type Resident = {
  key: string;
  transport: QuerySessionTransport;
  directory?: string;
  nodes: Map<string, CompleteTurnNode>;
};
let resident: Resident | undefined;
let queue: Promise<void> = Promise.resolve();
let idle: ReturnType<typeof setTimeout> | undefined;
let generation = 0;
async function releaseResident() {
  clearTimeout(idle);
  const old = resident;
  resident = undefined;
  if (!old) return;
  await old.transport.close();
  if (old.directory) rmSync(old.directory, { recursive: true, force: true });
}
/** Used before a search starts: actual child exit precedes the next allocation. */
export async function closeResidentQueries() {
  generation++;
  // Interrupt an in-flight native call, then wait for its serialized owner cleanup.
  if (resident) void resident.transport.close();
  await queue.catch(() => {});
  await releaseResident();
}
function serial<T>(work: () => Promise<T>): Promise<T> {
  const result = queue.then(work);
  queue = result.then(
    () => {},
    () => {},
  );
  return result;
}
function validateComplete(c: PagedTurnContext, path: TurnPath, value: unknown) {
  const n = completeNodeSchema.parse(value);
  if (
    hash(n.path) !== hash(path) ||
    hash(n.privateCards) !== hash(c.cards) ||
    hash(n.board) !==
      hash([
        ...c.board,
        ...path.flatMap((s) => (s.kind === "deal" ? [s.card] : [])),
      ])
  )
    throw Error("ARTIFACT_INCOMPLETE: complete node identity differs");
  for (const p of [0, 1] as const)
    for (const field of [
      "weights",
      "compatibleWeights",
      "equity",
      "ev",
    ] as const)
      if (n[field][p].length !== c.counts[p])
        throw Error("ARTIFACT_INCOMPLETE: complete node dimensions differ");
  if (
    n.weights.flat().some((w) => w < 0) ||
    n.compatibleWeights.flat().some((w) => w < 0)
  )
    throw Error("ARTIFACT_INCOMPLETE: negative reach mass");
  if (n.kind === "chance") {
    const probabilities = n.chanceCards.map((c) => c.probability),
      mass = n.compatibleWeights[0].reduce((s, w) => s + w, 0);
    if (
      n.terminal ||
      n.player !== null ||
      n.actions.length ||
      n.strategy.length ||
      n.actionEv.length ||
      ![3, 4].includes(n.board.length) ||
      !n.chanceCards.length ||
      new Set(n.chanceCards.map((c) => c.card)).size !== n.chanceCards.length ||
      n.chanceCards.some((c) => n.board.includes(c.card)) ||
      (mass > 0
        ? probabilities.some((p) => p === null) ||
          Math.abs(
            probabilities.reduce<number>((s, p) => s + (p ?? 0), 0) - 1,
          ) > 1e-6
        : probabilities.some((p) => p !== null))
    )
      throw Error("ARTIFACT_INCOMPLETE: complete chance node differs");
  } else {
    if (n.terminal !== (n.kind === "terminal") || n.chanceCards.length)
      throw Error("ARTIFACT_INCOMPLETE: complete node kind differs");
    const {
      kind: _k,
      board: _b,
      chanceCards: _c,
      privateCards: _p,
      ...base
    } = n;
    validateNode({ ...base, path: [] }, c.counts);
  }
  return n;
}
const identitySchema = z.object({
  nativeSha256: z.string(),
  inputSha256: z.string(),
});
function identity(c: PagedTurnContext, response: unknown) {
  const id = identitySchema.parse(response);
  if (id.nativeSha256 !== c.nativeHash || id.inputSha256 !== c.inputHash)
    throw Error("ARTIFACT_INCOMPLETE: query response identity differs");
}

/** Global single resident, bounded two-node cache; both players/pages share each snapshot. */
function withResident<T>(
  c: PagedTurnContext,
  budget: QueryDeadline | undefined,
  work: (
    current: Resident,
    call: (request: object) => Promise<unknown>,
  ) => Promise<T>,
) {
  const requestedGeneration = generation;
  return serial(async () => {
    if (requestedGeneration !== generation || hasEngineSearch())
      throw Error("RESOURCE_LIMIT: 查询已失效或求解正在使用内存");
    const model = solverModel(c.version ?? 4),
      deadline = Math.min(
        Date.now() + model.queryTimeoutMs,
        budget?.deadlineAtUnixMs ?? Infinity,
      );
    const call = (transport: QuerySessionTransport, request: object) =>
      transport.call(request, deadline - Date.now(), budget?.signal);
    const key = `${c.version ?? 4}:${c.nativeHash}:${c.inputHash}`;
    try {
      clearTimeout(idle);
      if (!resident || resident.key !== key) {
        await releaseResident();
        if (budget?.signal.aborted)
          throw Error("BUDGET_EXHAUSTED: query cancelled");
        if (!c.nativeFile && (!c.bytes || hash(c.bytes) !== c.nativeHash))
          throw Error("ARTIFACT_INCOMPLETE: native checksum differs");
        if (c.counts.some((n) => n > model.maxCombos))
          throw Error("ARTIFACT_INCOMPLETE: query capacity differs");
        const directory = c.nativeFile
          ? undefined
          : mkdtempSync(join(tmpdir(), "riverline-resident-"));
        const file = c.nativeFile ?? join(directory!, "solution.bin");
        if (directory) writeFileSync(file, c.bytes!, { flag: "wx" });
        const transport = new QuerySessionTransport(
          model.maxMemoryBytes + RESERVE,
        );
        resident = { key, transport, directory, nodes: new Map() };
        const capabilities = z
          .object({
            protocolVersion: z.literal("riverline-query/1"),
            schemas: z.array(z.number()),
            maxResidentSolutions: z.literal(1),
          })
          .parse(await call(transport, { operation: "capabilities" }));
        if (!capabilities.schemas.includes(c.version ?? 4))
          throw Error("UNSUPPORTED_INPUT: native session schema");
        identity(
          c,
          await call(transport, {
            operation: "open",
            file,
            query: {
              schemaVersion: c.version ?? 4,
              nativeSha256: c.nativeHash,
              inputSha256: c.inputHash,
              path: [],
              maxMemoryBytes: model.maxMemoryBytes,
            },
          }),
        );
      }
      const current = resident;
      const result = await work(current, (request) =>
        call(current.transport, request),
      );
      if (
        requestedGeneration !== generation ||
        budget?.signal.aborted ||
        deadline <= Date.now()
      )
        throw Error("BUDGET_EXHAUSTED: stale native query");
      idle = setTimeout(() => {
        void serial(releaseResident);
      }, 60_000);
      idle.unref();
      return result;
    } catch (e) {
      await releaseResident();
      throw e;
    }
  });
}

export function queryCompleteNode(
  c: PagedTurnContext,
  path: TurnPath,
  budget?: QueryDeadline,
) {
  return withResident(c, budget, async (current, call) => {
    const pathKey = JSON.stringify(path);
    let node = current.nodes.get(pathKey);
    if (!node) {
      const raw = await call({ operation: "node", path });
      identity(c, raw);
      node = validateComplete(
        c,
        path,
        z.object({ node: z.unknown() }).parse(raw).node,
      );
      current.nodes.set(pathKey, node);
      while (current.nodes.size > 2)
        current.nodes.delete(current.nodes.keys().next().value!);
    }
    return node;
  });
}

const reportSide = z
  .object({
    player: z.union([z.literal(0), z.literal(1)]),
    compatibleMass: z.number().finite().nonnegative(),
    ev: z.number().finite().nullable(),
    equity: z.number().finite().nullable(),
    frequencies: z
      .array(z.number().finite().min(0).max(1.000001))
      .max(130)
      .nullable(),
    coverage: z.enum(["available", "zero-reach"]),
  })
  .strict();
export const nativeReportChunkSchema = z
  .object({
    nativeSha256: z.string(),
    inputSha256: z.string(),
    source: z.null(),
    path: turnNodeSchema.shape.path,
    total: z.number().int().min(1).max(49),
    offset: z.number().int().min(0).max(49),
    nextOffset: z.number().int().min(0).max(49),
    complete: z.boolean(),
    rows: z
      .array(
        z
          .object({
            key: z
              .object({
                nativeSha256: z.string(),
                inputSha256: z.string(),
                path: turnNodeSchema.shape.path,
                card: turnNodeSchema.shape.board.element,
              })
              .strict(),
            probability: z.number().finite().min(0).max(1).nullable(),
            result: z.discriminatedUnion("ok", [
              z.object({ ok: z.literal(false), error: z.string() }).strict(),
              z
                .object({
                  ok: z.literal(true),
                  kind: turnNodeSchema.shape.kind,
                  actions: z.array(z.string()).max(130),
                  sides: z.tuple([reportSide, reportSide]),
                })
                .strict(),
            ]),
          })
          .strict(),
      )
      .max(4),
  })
  .strict();
export type NativeReportChunk = z.infer<typeof nativeReportChunkSchema>;
export function queryNativeReportChunk(
  c: PagedTurnContext,
  path: TurnPath,
  offset: number,
  limit = 4,
  budget?: QueryDeadline,
) {
  if (
    !Number.isInteger(offset) ||
    offset < 0 ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 4
  )
    throw Error("VALIDATION_ERROR: report chunk bounds");
  return withResident(c, budget, async (_current, call) => {
    const raw = await call({ operation: "report", path, offset, limit });
    identity(c, raw);
    const chunk = nativeReportChunkSchema.parse(raw);
    if (
      hash(chunk.path) !== hash(path) ||
      chunk.offset !== offset ||
      chunk.nextOffset !== offset + chunk.rows.length ||
      chunk.complete !== (chunk.nextOffset === chunk.total) ||
      chunk.rows.some(
        (row) =>
          row.key.nativeSha256 !== c.nativeHash ||
          row.key.inputSha256 !== c.inputHash ||
          hash(row.key.path) !== hash(path),
      )
    )
      throw Error("ARTIFACT_INCOMPLETE: report identity/progress differs");
    for (const row of chunk.rows)
      if (row.result.ok) {
        for (const p of [0, 1] as const) {
          const side = row.result.sides[p];
          if (
            side.player !== p ||
            (side.compatibleMass > 0
              ? side.coverage !== "available" ||
                side.ev === null ||
                side.equity === null
              : side.coverage !== "zero-reach" ||
                side.ev !== null ||
                side.equity !== null ||
                side.frequencies !== null) ||
            (side.frequencies !== null &&
              (side.frequencies.length !== row.result.actions.length ||
                Math.abs(side.frequencies.reduce((a, b) => a + b, 0) - 1) >
                  1e-5))
          )
            throw Error("ARTIFACT_INCOMPLETE: report aggregate differs");
        }
      }
    return chunk;
  });
}

const attributionSix = z.array(z.number().finite()).length(6);
const attributionRow = z.discriminatedUnion("coverage", [
  z
    .object({
      combo: z.string().regex(/^(?:[2-9TJQKA][shdc]){2}$/),
      coverage: z.literal("available"),
      probabilities: attributionSix,
      contributions: attributionSix,
      totalEv: z.number().finite(),
      nodeEv: z.number().finite(),
      cachedNodeEv: z.number().finite().optional(),
    })
    .strict(),
  z
    .object({
      combo: z.string().regex(/^(?:[2-9TJQKA][shdc]){2}$/),
      coverage: z.literal("zero-reach"),
      probabilities: z.null(),
      contributions: z.null(),
    })
    .strict(),
]);
const attributionSchema = z
  .object({
    path: turnPathSchema,
    categories: z.tuple([
      z.literal("hero-fold"),
      z.literal("opponent-first-decision-fold"),
      z.literal("opponent-later-fold"),
      z.literal("no-new-investment-showdown"),
      z.literal("passive-investment-showdown"),
      z.literal("aggressive-investment-showdown"),
    ]),
    sides: z
      .array(
        z
          .object({
            player: z.union([z.literal(0), z.literal(1)]),
            rows: z.array(attributionRow).max(1176),
          })
          .strict(),
      )
      .length(2),
    visitedNodes: z.number().int().min(1).max(4096),
    exact: z.literal(true),
    referenceEv: z.literal("frozen-strategy-replay").optional(),
    origin: z.literal("current-node-gross-return-minus-future-own-investment"),
    probabilityTolerance: z.literal(0.0001),
    evAbsoluteToleranceCentibb: z.literal(0.01),
    evRelativeTolerance: z.literal(0.00001),
  })
  .strict();
export const hasPinnedAttribution = () =>
  hasPinnedQuerySession() &&
  componentLock.components.solver.files.some((f) =>
    f.productPath.endsWith("/src/attribution.rs"),
  );
export function queryNativeAttribution(
  c: PagedTurnContext,
  path: TurnPath,
  limit: number,
  budget: QueryDeadline,
) {
  if (!hasPinnedAttribution())
    throw Error("UNSUPPORTED_INPUT: 正式 Solver 暂未安装 EV 归因");
  return withResident(c, budget, async (_current, call) => {
    const raw = await call({ operation: "attribution", path, limit });
    identity(c, raw);
    const a = attributionSchema.parse(
      z.object({ attribution: z.unknown() }).parse(raw).attribution,
    );
    const comboKey = (v: string) => [v.slice(0, 2), v.slice(2)].sort().join("");
    if (
      hash(a.path) !== hash(path) ||
      a.visitedNodes > limit ||
      Boolean(a.referenceEv) !== (c.version === 9) ||
      !([0, 1] as const).every((p) => {
        const rs = a.sides.find((s) => s.player === p)?.rows;
        if (
          !rs ||
          rs.length !== c.counts[p] ||
          rs.length !== c.cards[p].length ||
          new Set(rs.map((r) => comboKey(r.combo))).size !== rs.length ||
          !rs.every((r, i) => comboKey(r.combo) === comboKey(c.cards[p][i]))
        )
          return false;
        return rs.every(
          (r) =>
            r.coverage === "zero-reach" ||
            ((r.cachedNodeEv !== undefined) === Boolean(a.referenceEv) &&
              r.probabilities.every(
                (n) => n >= 0 && n <= 1 + a.probabilityTolerance,
              ) &&
              Math.abs(r.probabilities.reduce((s, x) => s + x, 0) - 1) <=
                a.probabilityTolerance &&
              Math.abs(
                r.contributions.reduce((s, x) => s + x, 0) - r.totalEv,
              ) <= 1e-6 &&
              Math.abs(r.totalEv - r.nodeEv) <=
                a.evAbsoluteToleranceCentibb +
                  a.evRelativeTolerance * Math.abs(r.nodeEv)),
        );
      })
    )
      throw Error("ARTIFACT_INCOMPLETE: 终局归因身份或数值守恒不一致");
    return a;
  });
}

/** Exact conditional runout of the existing fixed strategy; never resizes or re-solves a tree. */
export function querySelectedRiverAttribution(
  c: PagedTurnContext,
  path: TurnPath,
  riverCards: readonly string[],
  player: 0 | 1,
  limit: number,
  actionIndex: number | undefined,
  budget: QueryDeadline,
) {
  if (
    !hasPinnedQuerySession() ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 4096
  )
    throw Error("UNSUPPORTED_INPUT: invalid conditional runout query");
  const chosen = new Set(riverCards);
  if (!chosen.size || chosen.size !== riverCards.length || chosen.size > 48)
    throw Error("UNSUPPORTED_INPUT: 指定河牌列表须非空且没有重复");
  return withResident(c, budget, async (_current, call) => {
    const read = async (where: TurnPath) => {
      const raw = await call({ operation: "node", path: where });
      identity(c, raw);
      return validateComplete(
        c,
        where,
        z.object({ node: z.unknown() }).parse(raw).node,
      );
    };
    const root = await read(path);
    if (
      root.terminal ||
      root.board.length !== 4 ||
      root.board.some((card) => chosen.has(card))
    )
      throw Error(
        "UNSUPPORTED_INPUT: 指定河牌只适用于转牌未结束的节点及未出现的牌",
      );
    if (
      actionIndex !== undefined &&
      (root.player !== player || !root.actions[actionIndex])
    )
      throw Error("UNSUPPORTED_INPUT: 当前行动方没有该行动");
    const size = c.counts[player];
    type Branch = {
      path: TurnPath;
      river: boolean;
      aggression: boolean;
      passive: boolean;
      opponentTurns: number;
      folder?: 0 | 1;
    };
    const initial: Branch = {
      path,
      river: false,
      aggression: false,
      passive: false,
      opponentTurns: 0,
    };
    const states = [initial];
    const counts = Array.from({ length: size }, () => Array<number>(6).fill(0));
    const evs = counts.map(() => Array<number>(6).fill(0));
    let visitedNodes = 0;
    while (states.length) {
      const branch = states.pop()!;
      if (++visitedNodes > limit)
        throw Error("RESOURCE_LIMIT: 指定河牌归因超出节点预算");
      const n = branch === initial ? root : await read(branch.path);
      if (n.terminal) {
        if (!branch.river) continue;
        const cls =
          branch.folder === player
            ? 0
            : branch.folder !== undefined
              ? branch.opponentTurns > 0
                ? 2
                : 1
              : branch.aggression
                ? 5
                : branch.passive
                  ? 4
                  : 3;
        for (let i = 0; i < size; i++) {
          const rootWeight = root.compatibleWeights[player][i];
          if (rootWeight <= 0) continue;
          // Exactly one river is chosen from 44 remaining after both private pairs.
          const fraction = n.compatibleWeights[player][i] / (44 * rootWeight);
          const payoff =
            n.ev[player][i] - (n.invested[player] - root.invested[player]);
          counts[i][cls] += fraction;
          evs[i][cls] += fraction * payoff;
        }
      } else if (n.kind === "chance") {
        if (branch.river || n.board.length !== 4)
          throw Error("ARTIFACT_INCOMPLETE: 河牌归因意外进入其它发牌分支");
        for (const { card } of n.chanceCards) {
          if (chosen.has(card))
            states.push({
              ...branch,
              path: [...branch.path, { kind: "deal", card }],
              river: true,
            });
        }
      } else {
        if (n.player === null)
          throw Error("ARTIFACT_INCOMPLETE: 决策缺少行动方");
        n.actions.forEach((action, index) => {
          if (
            branch === initial &&
            actionIndex !== undefined &&
            index !== actionIndex
          )
            return;
          const fold = action === "Fold";
          // A fold before the river cannot reach the conditioning event.
          if (fold && !branch.river) return;
          states.push({
            path: [...branch.path, { kind: "action", index }],
            river: branch.river,
            aggression:
              branch.aggression ||
              (n.player === player && /^(Bet|Raise|AllIn)\(/.test(action)),
            passive:
              branch.passive || (n.player === player && action === "Call"),
            opponentTurns:
              branch.opponentTurns + Number(!fold && n.player !== player),
            folder: fold ? n.player! : undefined,
          });
        });
      }
    }
    const rows = counts.flatMap((parts, i) => {
      const event = parts.reduce((sum, value) => sum + value, 0);
      if (event <= 0) return [];
      if (
        !Number.isFinite(event) ||
        event > Math.min(1, chosen.size / 44) + 1e-6
      )
        throw Error("ARTIFACT_INCOMPLETE: 指定河牌的到达质量不守恒");
      const probabilities = parts.map((part) => part / event);
      const contributions = evs[i].map((part) => part / event / 100);
      const totalEv = contributions.reduce((sum, amount) => sum + amount, 0);
      if (
        !Number.isFinite(totalEv) ||
        Math.abs(probabilities.reduce((sum, x) => sum + x, 0) - 1) > 1e-8
      )
        throw Error("ARTIFACT_INCOMPLETE: 指定河牌归因不守恒");
      return [
        {
          combo: c.cards[player][i],
          coverage: "available" as const,
          probabilities,
          contributions,
          totalEv,
          nodeEv: root.ev[player][i] / 100,
          event,
        },
      ];
    });
    return {
      rows,
      visitedNodes,
      action: actionIndex === undefined ? undefined : root.actions[actionIndex],
    };
  });
}
