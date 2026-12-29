import { spawn } from "node:child_process";
import {
  botReplySchema,
  type BotReply,
  type BotRequest,
} from "../../contracts/bot.ts";
import {
  desktopBots,
  sixmaxEnvironment,
  sixmaxId,
  prepareSixmaxLaunch,
} from "./sixmax-package.ts";

type Pending = {
  request: BotRequest;
  deadline: number;
  resolve: (reply: BotReply) => void;
  reject: (reason: Error) => void;
};

type Generation = {
  ready: Promise<void>;
  reserved?: boolean;
  pending?: Pending;
  send: (line: string) => void;
  stop: (reason: Error) => void;
};

// The pinned runtime distinguishes a capped raise from a safe action. A
// timeout may not authorize a legal but aggressive wager or arbitrary text.
function validFallback(result: BotReply, input: BotRequest) {
  const { fallback, action } = result;
  if (fallback === null) return true;
  if (fallback === "size_capped")
    return (
      action.kind === "raise" &&
      action.amount === input.legal.find((m) => m.kind === "raise")?.max
    );
  if (
    ![
      "size_below_min",
      "intent_not_legal",
      "local_deadline",
      "policy_error",
    ].includes(fallback) &&
    !(input.street > 0 && fallback === "unsupported_postflop_menu") &&
    !(
      input.street === 0 &&
      /^unsupported_preflop_(?:rfi|bb_option|limped|vs_reraise|multiway|vs_open)$/.test(
        fallback,
      )
    )
  )
    return false;
  const safe = ["check", "fold", "call", "raise"]
    .map((kind) => input.legal.find((m) => m.kind === kind))
    .find((entry) => entry !== undefined);
  return (
    safe?.kind === action.kind &&
    (safe.kind !== "raise" || action.amount === safe.min)
  );
}

function validAnswer(frame: unknown, pending: Pending) {
  if (
    !frame ||
    typeof frame !== "object" ||
    !("ok" in frame) ||
    frame.ok !== true ||
    !("reply" in frame) ||
    Object.keys(frame).length !== 2
  )
    throw Error();
  const result = botReplySchema.parse(frame.reply);
  const input = pending.request,
    action = result.action;
  const menu = input.legal.find((m) => m.kind === action.kind);
  if (
    result.source !== sixmaxId ||
    result.requestId !== input.requestId ||
    result.handId !== input.handId ||
    result.revision !== input.revision ||
    result.sequence !== input.sequence ||
    result.elapsedMs > input.budgetMs + 100 ||
    !validFallback(result, input) ||
    !menu ||
    (action.kind === "raise"
      ? action.amount === undefined ||
        action.amount < menu.min! ||
        action.amount > menu.max!
      : action.amount !== undefined)
  )
    throw Error();
  return result;
}

// One stateless interpreter, one outstanding request. All callbacks, buffers and
// timers belong to the generation that created them, including startup failures.
export class SixmaxWorker {
  private current?: Generation;
  private draining = new Set<Promise<void>>();
  constructor(private command?: { binary: string; args: string[] }) {}

  private open(): Generation {
    if (this.current) return this.current;
    if (desktopBots && this.command)
      throw Error("六人 Bot 安装校验失败，请恢复原版组件后重试");
    const installation = prepareSixmaxLaunch();
    const command = this.command ?? installation;
    const startChild = () =>
      spawn(command.binary, command.args, {
        windowsHide: true,
        stdio: ["pipe", "pipe", "pipe"],
        cwd: this.command ? undefined : installation.cwd,
        env: sixmaxEnvironment(),
      });
    let child;
    try {
      child = startChild();
    } catch {
      installation.release();
      throw Error("六人 Bot 进程启动失败");
    }
    const closed = new Promise<void>((resolve) =>
      child.once("close", () => {
        installation.release();
        resolve();
      }),
    );
    this.draining.add(closed);
    void closed.then(() => this.draining.delete(closed));
    let accept!: () => void, reject!: (error: Error) => void;
    const ready = new Promise<void>((yes, no) => {
      accept = yes;
      reject = no;
    });
    let started = false;
    const fail = () => worker.stop(Error("六人 Bot 进程中断"));
    const worker: Generation = {
      ready,
      send: (line) => {
        try {
          child.stdin.write(line, (error) => {
            if (error) fail();
          });
        } catch {
          fail();
        }
      },
      stop: (error) => {
        if (this.current !== worker) return;
        this.current = undefined;
        clearTimeout(startup);
        if (!started) reject(error);
        if (worker.pending) {
          worker.pending.reject(error);
          worker.pending = undefined;
        }
        // There is no shell or worker tree. Terminate before closing the
        // blocked write end. close() joins the child's actual close event.
        if (child.exitCode === null && child.signalCode === null) child.kill();
        child.stdin.destroy();
      },
    };
    this.current = worker;
    const startup = setTimeout(
      () => worker.stop(Error("六人 Bot 预热超时")),
      5000,
    );
    child.on("error", fail);
    child.on("close", fail);
    child.stdin.on("error", fail);
    child.stdout.on("error", fail);
    child.stdout.on("end", fail);
    child.stderr.on("error", fail);
    child.stderr.resume();
    let buffer = Buffer.alloc(0);
    child.stdout.on("data", (bytes: Buffer) => {
      try {
        let i = 0;
        while (i < bytes.length && this.current === worker) {
          const j = bytes.indexOf(10, i);
          const part = bytes.subarray(i, j < 0 ? bytes.length : j);
          if (buffer.length + part.length > 16384) throw Error();
          buffer = Buffer.concat([buffer, part]);
          if (j < 0) return;
          const frame = JSON.parse(buffer.toString("utf8"));
          buffer = Buffer.alloc(0);
          i = j + 1;
          if (!started) {
            if (
              frame.ready !== true ||
              frame.contract !== "riverline-bot/2" ||
              frame.source !== sixmaxId ||
              Object.keys(frame).length !== 3
            )
              throw Error();
            started = true;
            clearTimeout(startup);
            // The pinned worker constructs Runtime and loads its tables before ready.
            installation.release();
            accept();
          } else {
            const p = worker.pending;
            if (!p) throw Error();
            const reply = validAnswer(frame, p);
            if (performance.now() > p.deadline) {
              worker.stop(Error("六人 Bot 本地截止超时"));
              return;
            }
            worker.pending = undefined;
            p.resolve(reply);
          }
        }
      } catch {
        worker.stop(Error("六人 Bot 响应或动作不符"));
      }
    });
    return worker;
  }

  async start() {
    await this.open().ready;
  }

  async decide(request: BotRequest) {
    // Explicit pre-deal warmup has its own window. A replacement generation
    // started *during* a decision gets only the remainder of that decision.
    const deadline = performance.now() + request.budgetMs + 100;
    const line = JSON.stringify(request) + "\n";
    if (Buffer.byteLength(line) > 65536) throw Error("六人 Bot 观察超限");
    const worker = this.open();
    if (worker.reserved) throw Error("六人 Bot 决策槽繁忙");
    worker.reserved = true;
    const expired = Error("六人 Bot 本地截止超时");
    const timer = setTimeout(
      () => worker.stop(expired),
      Math.max(0, deadline - performance.now()),
    );
    try {
      await worker.ready;
      if (this.current !== worker) throw Error("六人 Bot 进程已关闭");
      if (performance.now() >= deadline) {
        worker.stop(expired);
        throw expired;
      }
      return await new Promise<BotReply>((resolve, reject) => {
        worker.pending = { request, deadline, resolve, reject };
        worker.send(line);
      });
    } finally {
      clearTimeout(timer);
      worker.reserved = false;
    }
  }
  async close() {
    this.current?.stop(Error("六人 Bot 已关闭"));
    await Promise.all(this.draining);
  }
}
