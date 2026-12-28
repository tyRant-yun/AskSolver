import { randomUUID } from "node:crypto";
import { z } from "zod";
import { problem } from "./observe.ts";
import type { presentationTarget } from "../../contracts/research-harness.ts";

const viewer = z.string().uuid();
const desktopMessage = z.discriminatedUnion("action", [
  z.strictObject({ viewer, action: z.literal("leave") }),
  z.strictObject({
    viewer,
    action: z.literal("poll"),
    ack: z
      .strictObject({
        id: viewer,
        status: z.enum(["shown", "failed"]),
      })
      .optional(),
  }),
]);

export type Target = {
  study: string;
  initialPath: string;
  panel: z.infer<typeof presentationTarget>["panel"];
  seat?: 0 | 1;
  hand?: string;
  combo?: string;
  /** Only a trusted, authenticated embedded decision target has this proof. */
  proofTarget?: z.infer<typeof presentationTarget>;
  comparison?: {
    actions: string[];
    before: number[];
    after: number[];
    seat: 0 | 1;
    beforeEv: number;
    afterEv: number;
  };
};

// A single temporary presentation surface. A disconnected desktop cannot
// accumulate queued navigation commands to be delivered on a later connection.
export function presentation(now = Date.now, timeout = 15000) {
  let active = "",
    until = 0;
  let pending:
    | {
        command: Target & { id: string };
        finish: (result: "shown" | "failed" | "lost") => void;
      }
    | undefined;
  const live = () => !!active && now() < until;
  function reset() {
    active = "";
    until = 0;
    pending?.finish("lost");
  }
  function desktop(raw: unknown, enabled: boolean) {
    const parsed = desktopMessage.safeParse(raw);
    if (!enabled) reset();
    if (!enabled || !parsed.success) return { active: false, command: null };
    const msg = parsed.data;
    if (msg.action === "leave") {
      if (active === msg.viewer) reset();
      return { active: false, command: null };
    }
    if (!live()) reset();
    if (active && active !== msg.viewer)
      return { active: false, command: null };
    active = msg.viewer;
    until = now() + 4000;
    if (msg.ack && pending?.command.id === msg.ack.id)
      pending.finish(msg.ack.status);
    return { active: true, command: pending?.command ?? null };
  }
  function current() {
    if (!live())
      throw problem(
        "VIEW_UNAVAILABLE",
        "请在工作台的 AI 接入中进入 AI 演示并保持页面可见",
      );
    return active;
  }
  async function show(owner: string, target: Target) {
    if (current() !== owner)
      throw problem("VIEW_UNAVAILABLE", "演示窗口已切换");
    if (pending) throw problem("BUSY", "上一个节点还在展示中，请等待确认");
    const command = { ...target, id: randomUUID() };
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => finish("lost"), timeout);
      function finish(status: "shown" | "failed" | "lost") {
        clearTimeout(timer);
        pending = undefined;
        if (status === "shown") resolve();
        else
          reject(
            problem(
              "VIEW_UNAVAILABLE",
              status === "failed"
                ? "工作台未能显示目标节点"
                : "演示已退出或未收到工作台确认",
            ),
          );
      }
      pending = { command, finish };
    });
    return {
      status: "shown" as const,
      panel: target.panel,
      ...(target.hand?{hand:target.hand}:{}),
      combo: target.combo,
      seat: target.seat,
    };
  }
  return { desktop, reset, current, live, show };
}
