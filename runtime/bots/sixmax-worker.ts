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
  sixmaxInstallation,
} from "./sixmax-package.ts";

type Pending = {
  request: BotRequest;
  deadline: number;
  timer: ReturnType<typeof setTimeout>;
  resolve: (reply: BotReply) => void;
  reject: (reason: Error) => void;
};

type Generation = {
  ready: Promise<void>;
  pending?: Pending;
  send: (line: string) => void;
  stop: (reason: Error) => void;
};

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
    (result.fallback !== null &&
      !/^(?:size_capped|size_below_min|intent_not_legal|local_deadline|policy_error|unsupported_(?:preflop|postflop)_[a-z0-9_]+)$/.test(
        result.fallback,
      )) ||
    (result.fallback === "size_capped" &&
      (action.kind !== "raise" || action.amount !== menu?.max)) ||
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
    const installation = sixmaxInstallation(undefined, desktopBots, true);
    if (installation.issue || (desktopBots && this.command))
      throw Error("六人 Bot 安装校验失败，请恢复原版组件后重试");
    const command = this.command ?? installation;
    const child = spawn(command.binary, command.args, {
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
      cwd: this.command ? undefined : installation.cwd,
      env: sixmaxEnvironment(),
    });
    const closed = new Promise<void>((resolve) =>
      child.once("close", () => resolve()),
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
          clearTimeout(worker.pending.timer);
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
            accept();
          } else {
            const p = worker.pending;
            if (!p) throw Error();
            const reply = validAnswer(frame, p);
            if (performance.now() > p.deadline) {
              worker.stop(Error("六人 Bot 本地截止超时"));
              return;
            }
            clearTimeout(p.timer);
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
    const worker = this.open();
    await worker.ready;
    if (this.current !== worker) throw Error("六人 Bot 进程已关闭");
    if (worker.pending) throw Error("六人 Bot 决策槽繁忙");
    const line = JSON.stringify(request) + "\n";
    if (Buffer.byteLength(line) > 65536) throw Error("六人 Bot 观察超限");
    const ms = request.budgetMs + 100;
    return new Promise<BotReply>((resolve, reject) => {
      const deadline = performance.now() + ms;
      const timer = setTimeout(
        () => worker.stop(Error("六人 Bot 本地截止超时")),
        ms,
      );
      worker.pending = { request, deadline, timer, resolve, reject };
      worker.send(line);
    });
  }
  async close() {
    this.current?.stop(Error("六人 Bot 已关闭"));
    await Promise.all(this.draining);
  }
}
