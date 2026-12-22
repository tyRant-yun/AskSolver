import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { link, mkdir, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { type StudyHost, verifySources } from "./resident-evaluation.ts";
import { type CpuStudyOrigin, studyAction } from "./cpu-study.ts";
import type { CompleteTurnNode } from "./query-session.ts";
import type { TurnPath } from "../../contracts/solver/turn.ts";

// The pinned Solver owns the public template, FP32 layout, compression,
// manifest and readback. Node reads use the same checked session as the UI.
// The subprocess never gets a solver path, a user script or a native blob.
const producer = String.raw`
import sys,json,math,hashlib,shutil
from array import array
from pathlib import Path
sys.path.insert(0,sys.argv[1])
from cuda.worker import game
from study import blocks,model
from study.stream_reader import StreamStudy,_actions

def emit(**msg):
    print(json.dumps(msg,allow_nan=False,separators=(",",":")),flush=True)
def require(ok):
    if not ok: raise ValueError("CPU node data differs from source")
class DifferentTree(Exception): pass
def match(ok):
    if not ok: raise DifferentTree()
def digest(data):
    return hashlib.sha256(json.dumps(data,sort_keys=True,separators=(",",":")).encode()).hexdigest()
def main():
    init=json.loads(input())
    spec,origin=init["spec"],init["origin"]
    target=Path(sys.argv[2])
    try:
        g=game.Game(spec)
        tree=game.Tree(g)
    except (ValueError,KeyError,IndexError):
        raise DifferentTree()
    board=spec["board"]
    width=sum(g.widths)
    def bank_size(nodes):
        return 8*(len(nodes)*width+sum(len(n.edges)*g.widths[n.seat] for n in nodes if n.kind=="d"))
    trunk,group=bank_size(tree.trunk),bank_size(tree.group)
    if max(trunk,group)>1024**3 or shutil.disk_usage(target.parent).free < (trunk+49*group)*1.01+128*1024**2:
        emit(error="capacity")
        return
    origin.update(nodes=tree.nodes,sourceBoard=board,absoluteReach=1.,prefix=[])
    context=digest({k:v for k,v in spec.items() if k!="board"})
    origin["contextId"]=context
    identity=model.Game(model.Node(tuple(board),(0.,0.)),g.pot/100,g.hands,g.weights,origin)
    meta=dict(gameId=identity.identity(),contextId=digest([context,[]]),currency="bb",spec=spec,
        game=dict(board=board,potBb=g.pot/100,paidBb=[0.,0.],hands=g.hands,weights=g.weights),
        provenance=origin,scope="complete-tree",mode="fixed-policy",analysis="riverline-policy-evaluation/2",
        storage=blocks.FORMAT,strategyEncoding="raw-average-fp32",
        units=dict(amount="cbb",ev="display-bb",quality="centred-bb",frequency="fraction",equity="fraction"),
        capabilities=["strategy","eq","ev","actionEv","reports"])
    def order(side,expected):
        def key(h): return tuple(sorted((h[:2],h[2:])))
        lookup={key(c):i for i,c in enumerate(side)}
        require(len(side)==len(lookup)==len(expected))
        return [lookup[key(c)] for c in expected]
    perm=[order(side,hands) for side,hands in zip(init["cards"],g.hands)]
    def bank(nodes,start,paths,turn=None):
        values,strategies,action_ev=array("f"),array("f"),array("f")
        for i,n in enumerate(nodes,start):
            path=paths.pop(i)
            emit(path=path)
            data=json.loads(input())
            kind={"d":"decision","c":"chance"}.get(n.kind,"terminal")
            match(data["kind"]==kind and data["actor"]==(n.seat if n.kind=="d" else None))
            if n.kind=="d":
                labels=_actions(n)
                match(labels==data["actions"])
                count=g.widths[n.seat]
                for a,(_,child) in enumerate(n.edges):
                    paths[child]=path+[a]
                    strategies.extend(data["strategy"][a*count+j] for j in perm[n.seat])
                    action_ev.extend(data["actionEv"][a*count+j]/100 for j in perm[n.seat])
                for j in range(count):
                    require(abs(math.fsum(data["strategy"][j::count])-1)<1e-5 or data["blocked"][j])
            elif n.kind=="c":
                cards=[game.DECK[c] for c in g.cards if game.DECK[c]!=turn]
                match(sorted(cards)==sorted(data["deals"]))
                if turn is not None:
                    require(len(n.edges)==len(cards))
                    for card,(_,child) in zip(cards,n.edges):
                        paths[child]=path+[card]
                else:
                    frontier[n.edges[0][1]]=path
            for k,scale in (("ev",100),("equity",1)):
                for side in (0,1):
                    values.extend(data[k][side][j]/scale for j in perm[side])
        require(not paths and all(math.isfinite(x) for plane in (values,strategies,action_ev) for x in plane))
        return values,strategies,action_ev
    frontier={}
    head=bank(tree.trunk,0,{0:[]})
    def banks():
        for group,card in enumerate(g.cards,1):
            turn=game.DECK[card]
            paths={index:path+[turn] for index,path in frontier.items()}
            yield (group,*bank(tree.group,tree.ntrunk,paths,turn))
        yield (0,*head)
    sha=blocks.write(target,meta,banks())
    with StreamStudy(target,sha) as reader:
        require(reader.summary([])["board"]==board)
    emit(manifestSha256=sha,nodes=tree.nodes)
try:
    main()
except DifferentTree:
    emit(error="template")
`;

type Menu = { bet: string; raise: string };
const reply = z.union([
  z.object({
    path: z
      .array(
        z.union([
          z.number().int().nonnegative(),
          z.string().regex(/^[2-9TJQKA][cdhs]$/),
        ]),
      )
      .max(64),
  }),
  z.object({ error: z.enum(["template", "capacity"]) }),
  z.object({
    manifestSha256: z.string().regex(/^[a-f0-9]{64}$/),
    nodes: z.number().int().positive(),
  }),
]);
export async function writeCpuStream(
  host: StudyHost,
  folder: string,
  origin: CpuStudyOrigin,
  menus: Record<string, Menu[]>,
  read: (p: TurnPath) => Promise<CompleteTurnNode>,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  if (origin.prefix.length) return;
  await verifySources(host.evaluationRoot);
  const root = await read([]);
  if (root.board.length !== 3) return;
  const streetMenus = Object.fromEntries(
    Object.entries(menus).map(([k, pair]) => [
      k,
      pair.map(({ bet, raise }) => ({
        bet: bet.replace(/\ba\b/gi, "jam"),
        raise: raise
          .replace(/^@0:$/, "")
          .replace(/@1:/g, "")
          .replace(/\ba\b/gi, "jam"),
      })),
    ]),
  );
  const spec = {
    format: "riverline-resident-flop/1",
    board: root.board,
    pot: origin.pot,
    stack: origin.stack,
    minBet: 1,
    streetMenus,
    ranges: root.privateCards.map((cards, s) =>
      Object.fromEntries(cards.map((c, i) => [c, root.weights[s][i]])),
    ),
  };
  await mkdir(folder, { recursive: true });
  const temp = await mkdtemp(join(folder, ".stream-")),
    output = join(temp, "archive.rls");
  const child = spawn(
    host.python,
    ["-I", "-S", "-B", "-c", producer, host.evaluationRoot, output],
    { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] },
  );
  const closed = new Promise<number | null>((resolve) =>
    child.once("close", (code) => resolve(code)),
  );
  const stop = () => {
    child.kill();
  };
  child.once("error", stop);
  child.stdin.on("error", stop);
  child.stderr.resume();
  const timeout = setTimeout(stop, 30 * 60 * 1000);
  signal.addEventListener("abort", stop, { once: true });
  try {
    signal.throwIfAborted();
    const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
    const send = (data: unknown) =>
      new Promise<void>((resolve, reject) => {
        child.stdin.write(JSON.stringify(data) + "\n", (err) =>
          err ? reject(err) : resolve(),
        );
      });
    await send({ spec, origin, cards: root.privateCards });
    for await (const line of lines) {
      signal.throwIfAborted();
      const msg = reply.parse(JSON.parse(line));
      if ("error" in msg) {
        if (msg.error === "template") return;
        throw Error("整树分组超出内存预算或磁盘空间不足，请在下一街保存子树。");
      }
      if ("manifestSha256" in msg) {
        if ((await closed) !== 0) break;
        signal.throwIfAborted();
        const archive = join(folder, msg.manifestSha256 + ".rls");
        await link(output, archive);
        return { ...msg, archive };
      }
      const path: TurnPath = msg.path.map((x) =>
        typeof x === "number"
          ? { kind: "action", index: x }
          : { kind: "deal", card: x },
      );
      const n = path.length ? await read(path) : root;
      const { kind, player, actions, ev, equity, strategy, actionEv } = n;
      await send({
        kind,
        actor: player,
        actions: actions.map((a) =>
          studyAction(a, n.invested[0] !== n.invested[1]),
        ),
        ev,
        equity,
        strategy,
        actionEv,
        deals: n.chanceCards.map((c) => c.card),
        blocked:
          player === null
            ? []
            : n.privateCards[player].map(
                (c) =>
                  n.board.includes(c.slice(0, 2)) ||
                  n.board.includes(c.slice(2)),
              ),
      });
    }
    signal.throwIfAborted();
    throw Error("整树写入未完成，原解保留。");
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener("abort", stop);
    stop();
    await closed;
    await rm(temp, { recursive: true, force: true, maxRetries: 3 });
  }
}
