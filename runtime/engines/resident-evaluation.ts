import {
  aggregateTerminals,
  attributeTerminals,
  terminalAttributionResult,
} from "./resident-attribution.ts";
import { liveStudy } from "./resident-live-values.ts";
import { execFile } from "node:child_process";
import { createInterface } from "node:readline";
import {
  readFile,
  writeFile,
  rename,
  unlink,
  stat,
  readdir,
} from "node:fs/promises";
import { randomUUID, createHash } from "node:crypto";
import { residentEvaluationSourceSha256 } from "../../contracts/solver/resident-worker-pin.ts";
import { join } from "node:path";
import { z } from "zod";
import type { residentPosition } from "./resident-position.ts";
import type { ResidentPage } from "./resident-flop.ts";
import type { ProgressSink } from "./resident-progress.ts";

// The runtime operator installs the same Solver revision as the CUDA worker.
// Never accept executable paths or a Study digest from a browser request.
export type StudyHost = { python: string; evaluationRoot: string };
type Host = StudyHost;
type Position = Awaited<ReturnType<typeof residentPosition>>;
type Receipt = {
  manifestSha256: string;
  inputSha256: string;
  publicNodes: number;
  gpu: { rounds: number };
  algorithm: string;
};
const bootstrap = `
import sys, json
sys.path.insert(0, sys.argv[1])
`;
const produce =
  bootstrap +
  `
from study.stream import produce
from study.capacity import Budget
# This sidecar is compared against the original physical RLP at each query.
# Quantized river policies cannot satisfy the FP32 binding checks.
def progress(group):
    print(group or 50, file=sys.stderr, flush=True)
print(json.dumps(produce(sys.argv[2], sys.argv[3], sys.argv[4], progress=progress,
    mode="full", fast_full=True, workers=4,
    budget=Budget(study_bytes=Budget().library_bytes)), allow_nan=False))
`;
// Portable compressed studies are separate from values.rls. Core authenticates
// the source, enforces capacity and audits all encoded blocks before publication.
const produceReduced = bootstrap + `
from study.stream import produce
from pathlib import Path
from study.store import open_study
from study.capacity import Budget
mode = sys.argv[5]
if mode not in ("compact", "standard"):
    raise ValueError("invalid reduced archive mode")
def progress(group):
    print(group or 50, file=sys.stderr, flush=True)
r = produce(sys.argv[2], sys.argv[3], sys.argv[4], mode=mode, progress=progress, budget=Budget(),
            cancel=Path(sys.argv[6]).exists)
with open_study(sys.argv[4], r["manifestSha256"]) as db:
    meta, node = db.meta, db.summary([])
    if (node["gameId"] != meta["gameId"] or node["path"] or node["kind"] != "decision"
        or not node["actions"] or node["board"] != meta["game"]["board"]
        or any(x is None for x in (*node["ev"], *node["eq"]))):
        raise ValueError("invalid portable root")
    r["verified"] = dict(storageMode=meta["storageMode"], scope=meta["scope"], gameId=meta["gameId"],
                         encoding=meta["strategyEncoding"], board=node["board"], source=meta["provenance"])
print(json.dumps(r, allow_nan=False))
`;
export function encodeReducedPolicy(host: Host, dir: string, manifest: string, out: string,
  mode: "compact" | "standard", cancelFile: string, send?: ProgressSink) {
  send?.({stage:"evaluate", rounds:0, limit:50});
  return invoke(host, produceReduced, [join(dir,"policy.rlp"), manifest, out, mode, cancelFile], send);
}
const queryBody = `
def query_values(db, path):
    node=db.summary(path)
    rows=[[],[]]
    for seat in (0,1):
        while True:
            part=db.page(path,seat,len(rows[seat]))
            rows[seat].extend(part["rows"])
            if len(rows[seat])>=part["total"]: break
            if not part["rows"]: raise ValueError("empty page")
    children=db.children(path) if node["kind"]=="chance" else []
    return dict(source=db.meta["provenance"],node=node,rows=rows,children=children)
`;
const query = bootstrap + queryBody + `
from study.stream_reader import StreamStudy
with StreamStudy(sys.argv[2], sys.argv[3]) as db:
    print(json.dumps(query_values(db, json.loads(sys.argv[4])), allow_nan=False))
`;
const queryLive = bootstrap + liveStudy + queryBody + `
with LiveStudy(sys.argv[2], sys.argv[3]) as db:
    path = json.loads(sys.argv[4])
    db.prepare_chance_children(path)
    result = query_values(db, path)
    db.check_source()
    print(json.dumps(result, allow_nan=False))
`;
const attributeLive = bootstrap + liveStudy + attributeTerminals + `
with LiveStudy(sys.argv[2], sys.argv[3]) as db:
    path = json.loads(sys.argv[4])
    result = attribute(db, path, json.loads(sys.argv[5]))
    node = db.summary(path)
    db.check_source()
    print(json.dumps(dict(source=db.meta["provenance"], node=node, result=result), allow_nan=False))
`;
// Detect accidental version drift in the trusted browser preview installation.
export async function verifySources(root: string) {
  const hash = createHash("sha256");
  for (const dir of ["study", "cuda/worker"]) {
    const names = (await readdir(join(root, dir)))
      .filter((n) => /\.(py|cpp|hpp)$/.test(n))
      .sort();
    for (const name of names)
      hash.update(dir + "/" + name + "\0").update(
        createHash("sha256")
          .update(await readFile(join(root, dir, name)))
          .digest(),
      );
  }
  if (hash.digest("hex") !== residentEvaluationSourceSha256)
    throw Error("CUDA_EVAL_UNAVAILABLE");
}
async function invoke(
  host: Host,
  code: string,
  args: string[],
  send?: ProgressSink,
  signal?: AbortSignal,
): Promise<unknown> {
  await verifySources(host.evaluationRoot);
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = execFile(
      host.python,
      [
        "-I",
        "-B",
        "-c",
        code,
        host.evaluationRoot,
        ...args,
      ],
      {
        cwd: host.evaluationRoot,
        windowsHide: true,
        signal,
        timeout: code === produce || code === produceReduced ? 1800000 : code === query ? 30000 : 120000,
        maxBuffer: 16 * 1024 * 1024,
        encoding: "utf8",
      },
      (error, out, err) => {
        if (error)
          return reject(
            Error(
              /insufficient staging disk|No space left/.test(err)
                ? "CUDA_EVAL_DISK"
                : "CUDA_EVAL_FAILED",
            ),
          );
        try {
          resolve(JSON.parse(out));
        } catch {
          reject(Error("CUDA_EVAL_FAILED"));
        }
      },
    );
    if (send && child.stderr)
      createInterface({ input: child.stderr }).on("line", (line) => {
        if (/^(?:[1-9]|[1-4][0-9]|50)$/.test(line))
          send({ stage: "evaluate", rounds: Number(line), limit: 50 });
      });
  });
}
const receipt = z.object({
  gameId: z.string().min(1),
  sourceManifestSha256: z.string(),
  manifestSha256: z.string().regex(/^[0-9a-f]{64}$/),
  nodes: z.number(),
  archiveBytes: z.number().positive(),
});
function check(value: unknown): asserts value {
  if (!value) throw Error("CUDA_EVAL_BINDING_FAILED");
}
export async function prepareEvaluation(
  host: Host,
  dir: string,
  r: Receipt,
  send?: ProgressSink,
) {
  // If publication succeeded on an earlier attempt, the caller can still
  // register the existing archive without rebuilding or overwriting it.
  if (await evaluationArgs(dir, r, [])) return;
  const temp = join(dir, randomUUID() + ".json");
  const file = join(dir, "values.rls");
  send?.({ stage: "evaluate", rounds: 0, limit: 50 });
  const raw = await invoke(
    host,
    produce,
    [join(dir, "policy.rlp"), r.manifestSha256, file],
    send,
  );
  try {
    const result = receipt.parse(raw);
    check(
      result.sourceManifestSha256 === r.manifestSha256 &&
        result.nodes === r.publicNodes &&
        result.archiveBytes === (await stat(file)).size,
    );
    await writeFile(temp, JSON.stringify(result), { flag: "wx" });
    await rename(temp, join(dir, "values.json"));
  } catch (error) {
    await unlink(temp).catch(() => {});
    await unlink(file).catch(() => {});
    throw error;
  }
}
const number = z.number().finite();
const pair = z.tuple([number.nullable(), number.nullable()]);
const summary = z.object({
  board: z.array(z.string()),
  actor: z.union([z.literal(0), z.literal(1)]).nullable(),
  kind: z.string(),
  potBb: number,
  absoluteReach: number,
  actions: z.array(z.string()),
  frequencies: z.array(number).nullable(),
  ev: pair,
  eq: pair,
});
const side = z.array(
  z.object({
    combo: z.string(),
    ev: number.nullable(),
    actionEv: z.array(number).nullable(),
    strategy: z.array(number).nullable(),
  }),
);
const payload = z.object({
  source: z.object({
    manifestSha256: z.string(),
    inputSha256: z.string(),
    rounds: number,
    algorithm: z.string(),
  }),
  node: summary,
  children: z.array(summary),
  rows: z.tuple([side, side]),
});
type Path = ResidentPage["path"];

// Only wire-sized node reports are kept, never solver planes or derived files.
// One live evaluator runs at a time per workbench, even across navigation.
export class ResidentEvCache {
  private readonly entries = new Map<string, Buffer>();
  private readonly controller = new AbortController();
  private bytes = 0;
  private tail = Promise.resolve();
  private static readonly budget = 16 * 1024 ** 2;
  private static readonly maxEntries = 32;

  async read<T>(
    host: Host, args: string[], kind: "node" | "attribution", schema: z.ZodType<T>,
    signal?: AbortSignal,
  ): Promise<T> {
    signal = signal ? AbortSignal.any([signal, this.controller.signal]) : this.controller.signal;
    const result = this.tail.then(async () => {
      signal?.throwIfAborted();
      const stamp = async () => {
        const s = await stat(args[0], { bigint: true });
        check(s.isFile());
        return [s.dev, s.ino, s.size, s.mtimeNs, s.ctimeNs].join(":");
      };
      const before = await stamp();
      const key = JSON.stringify([kind, before, ...args]);
      const cached = this.entries.get(key);
      if (cached) {
        this.entries.delete(key);
        this.entries.set(key, cached);
        return schema.parse(JSON.parse(cached.toString("utf8")));
      }
      const value = schema.parse(await invoke(host, kind === "node" ? queryLive : attributeLive,
        args, undefined, signal));
      signal?.throwIfAborted();
      check(await stamp() === before);
      const entry = Buffer.from(JSON.stringify(value));
      if (entry.length <= ResidentEvCache.budget) {
        while (this.entries.size >= ResidentEvCache.maxEntries ||
               this.bytes + entry.length > ResidentEvCache.budget) {
          const oldest = this.entries.entries().next().value!;
          this.entries.delete(oldest[0]);
          this.bytes -= oldest[1].length;
        }
        this.entries.set(key, entry);
        this.bytes += entry.length;
      }
      return value;
    });
    this.tail = result.then(() => {}, () => {});
    return result;
  }

  close() {
    this.controller.abort();
    this.entries.clear();
    this.bytes = 0;
  }
}
function close(a: number, b: number) {
  return Math.abs(a - b) <= 2e-5 * Math.max(1, Math.abs(b));
}
function actionName(action: string, stack: number) {
  if (action === "check" || action === "call" || action === "fold")
    return action[0].toUpperCase() + action.slice(1);
  const match = /^(bet|raise)-to:(\d+)$/.exec(action);
  check(match);
  return (
    (Number(match[2]) === stack
      ? "AllIn"
      : match[1] === "bet"
        ? "Bet"
        : "Raise") +
    "(" +
    match[2] +
    ")"
  );
}
async function evaluationArgs(dir: string, r: Receipt, path: Path) {
  let raw: string;
  try {
    raw = await readFile(join(dir, "values.json"), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  const meta = receipt.parse(JSON.parse(raw)),
    file = join(dir, "values.rls");
  check(
    meta.sourceManifestSha256 === r.manifestSha256 &&
      meta.nodes === r.publicNodes &&
      meta.archiveBytes === (await stat(file)).size,
  );
  return [file, meta.manifestSha256, routeArgument(path)];
}
function routeArgument(path: Path) {
  return JSON.stringify(path.map((s) => (s.kind === "deal" ? s.card : s.index)));
}
function liveArgs(dir: string, r: Receipt, path: Path) {
  return [join(dir, "policy.rlp"), r.manifestSha256, routeArgument(path)];
}
function verifySource(source: z.infer<typeof payload>["source"], r: Receipt) {
  check(
    source.manifestSha256 === r.manifestSha256 &&
      source.inputSha256 === r.inputSha256 &&
      source.rounds === r.gpu.rounds &&
      source.algorithm === r.algorithm,
  );
}
export async function readResidentAttribution(
  host: Host,
  dir: string,
  r: Receipt,
  request: {
    path: Path;
    player: 0 | 1;
    limit: number;
    id: string;
    actionIndex?: number;
    riverCards?: string[];
  },
  cache: ResidentEvCache,
) {
  const args = await evaluationArgs(dir, r, request.path);
  const schema = payload
    .pick({ source: true, node: true })
    .extend({ result: terminalAttributionResult });
  const options = JSON.stringify({ player: request.player, limit: request.limit,
    actionIndex: request.actionIndex, riverCards: request.riverCards });
  const { source, node, result } = args
    ? schema.parse(await invoke(host, bootstrap + aggregateTerminals, [...args, options]))
    : await cache.read(host, [...liveArgs(dir, r, request.path), options], "attribution", schema);
  verifySource(source, r);
  if ("error" in result)
    throw Error(
      result.error === "limit"
        ? "CUDA_ATTRIBUTION_LIMIT"
        : result.error === "empty"
          ? "CUDA_ATTRIBUTION_EMPTY"
          : "CUDA_ATTRIBUTION_INVALID",
    );
  const { id, player, limit, actionIndex, riverCards } = request;
  const action =
    actionIndex === undefined
      ? undefined
      : actionName(node.actions[actionIndex], -1);
  const weights: Record<string, number> = {};
  const rows = result.rows.map((row) => {
    if (row.coverage === "zero-reach") return row;
    const { event, reach, ...rest } = row;
    const key = [row.combo.slice(0, 2), row.combo.slice(2)].sort().join("");
    weights[key] = riverCards ? event : reach;
    return rest;
  });
  return {
    solution: { id, contentHash: r.manifestSha256 },
    player,
    limit,
    unit: "bb" as const,
    rows,
    visitedNodes: result.visitedNodes,
    ...(riverCards
      ? {
          runout: {
            card: riverCards[0],
            cards: riverCards,
            action,
            eventByCombo: weights,
          },
        }
      : action
        ? { conditional: { action, reachByCombo: weights } }
        : {}),
  };
}
export async function readEvaluation(
  host: Host,
  dir: string,
  r: Receipt,
  path: Path,
  p: Position,
  live?: { cache: ResidentEvCache; signal?: AbortSignal },
) {
  const args = await evaluationArgs(dir, r, path);
  const { source, node, children, rows } = args
    ? payload.parse(await invoke(host, query, args, undefined, live?.signal))
    : live
      ? await live.cache.read(host, liveArgs(dir, r, path), "node", payload, live.signal)
      : {};
  if (!source || !node || !children || !rows) return;
  verifySource(source, r);
  check(
    node.board.join("") === p.board.join("") &&
      node.actor === p.actor &&
      node.kind === p.kind &&
      close(node.potBb, p.context.potBb) &&
      close(node.absoluteReach, p.absoluteReach),
  );
  check(
    node.actions.length === p.actions.length &&
      node.actions.every(
        (a, i) =>
          actionName(a, -1) ===
          p.actions[i].replace(/^AllIn/, a.startsWith("bet") ? "Bet" : "Raise"),
      ),
  );
  const values = p.rows.map((side, s) => {
    const lookup = new Map(rows[s].map((row) => [row.combo, row]));
    return side.map((row) => {
      const v = lookup.get(row.combo);
      check(v);
      if (!row.conditionalProbability) return { evBb: null, actionEvBb: null };
      check(v.ev !== null);
      if (s === node.actor) {
        const mix = row.allocation,
          actions = v.actionEv;
        check(
          mix &&
            actions &&
            actions.length === mix.length &&
            v.strategy?.length === mix.length &&
            mix.every((f, i) => close(f, v.strategy![i])),
        );
        check(
          close(
            mix.reduce((sum, f, i) => sum + f * actions[i], 0),
            v.ev,
          ),
        );
      }
      return { evBb: v.ev, actionEvBb: v.actionEv };
    });
  });
  check(children.length === (p.deals?.length ?? 0));
  const report = p.deals?.map(({ card, probability }) => {
    const child = children.find((c) => c.board.at(-1) === card);
    check(
      child &&
        child.board.join("") === p.board.join("") + card &&
        close(child.absoluteReach, p.absoluteReach * probability),
    );
    if (probability > 0) {
      check(
        child.ev.every((v) => v !== null) && child.eq.every((v) => v !== null),
      );
      if (child.actor !== null)
        check(
          child.frequencies?.length === child.actions.length &&
            close(
              child.frequencies.reduce((a, b) => a + b, 0),
              1,
            ),
        );
    }
    const stack = Math.round(100 * p.stacks[child.actor ?? 0]);
    return {
      card,
      probability,
      status: probability > 0 ? "已查询" : "零发牌概率",
      ev0: child.ev[0],
      ev1: child.ev[1],
      eq0: child.eq[0],
      eq1: child.eq[1],
      sizeContext: {
        actor: child.actor,
        potBb: child.potBb,
        investedBb: [0, 0],
        bigBlind: 100,
      },
      actions: child.actions.map((a, i) => ({
        action: actionName(a, stack),
        frequency: child.frequencies?.[i] ?? null,
      })),
    };
  });
  // A report is a partition of this chance node. Never rescale a subset.
  if (report && p.absoluteReach > 0) {
    for (const s of [0, 1] as const) {
      const ev = node.ev[s],
        eq = node.eq[s];
      const mean = (key: "ev0" | "ev1" | "eq0" | "eq1") =>
        report.reduce((sum, row) => sum + row.probability * (row[key] ?? 0), 0);
      check(
        ev !== null &&
          eq !== null &&
          close(mean(s ? "ev1" : "ev0"), ev) &&
          close(mean(s ? "eq1" : "eq0"), eq),
      );
    }
  }
  return { values, report, ev: node.ev, studyDigest: args?.[1] };
}
