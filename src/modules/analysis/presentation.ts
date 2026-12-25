import { useEffect } from "react";
import { z } from "zod";
import type { OfflineTurnView } from "../../../contracts/solver/offline-turn-source";
import { comboKey } from "./workbench-data";
import { connectAnalysis } from "./client";

const viewerKey = "riverline.research.presentation.viewer";
const seat = z.union([z.literal(0), z.literal(1)]);
const frequency = z.number().min(0).max(1);
const comparison = z
  .object({
    actions: z.array(z.string()).min(1),
    before: z.array(frequency),
    after: z.array(frequency),
    seat,
    beforeEv: z.number(),
    afterEv: z.number(),
  })
  .refine(
    ({ actions, before, after }) =>
      actions.length === before.length && actions.length === after.length,
  );
export const target = z.object({
  id: z.uuid(),
  study: z.string().regex(/^study-[0-9a-f]{64}$/),
  initialPath: z.string().regex(/^(?:\d+(?:\.\d+)*)?$/),
  seat: seat.optional(),
  combo: z
    .string()
    .regex(/^(?:[AKQJT2-9][shdc]){2}$/i)
    .optional(),
  panel: z.enum(["strategy", "ev", "report"]),
  comparison: comparison.optional(),
});
const response = z.object({ active: z.boolean(), command: target.nullable() });
export type PresentationCommand = z.infer<typeof target>;
type Result = "shown" | "failed";
export type Presentation = PresentationCommand & {
  finish?: (status: Result) => void;
};

export function matchesPresentation(
  view: OfflineTurnView | undefined,
  { study, initialPath, seat, combo, panel, comparison }: Presentation,
) {
  if (
    view?.nonterminalEv !== "ARCHIVED" ||
    view.key !== study ||
    view.path.join(".") !== initialPath ||
    (seat !== undefined && view.player !== seat)
  )
    return false;
  if (panel === "report")
    return (
      view.kind === "chance" && view.study.reports && !combo && !comparison
    );
  if (
    view.kind !== "decision" ||
    view.actor !== view.player ||
    !view.menu?.length
  )
    return false;
  if (
    comparison &&
    (panel !== "strategy" ||
      initialPath !== "" ||
      comparison.seat !== view.actor ||
      comparison.actions.length !== view.study.actions.length ||
      comparison.actions.some((action, i) => action !== view.study.actions[i]))
  )
    return false;
  if (
    panel === "ev" &&
    (!view.study.reports || view.study.valueStatus==="deferred" ||
      view.study.scope !== "complete-tree" ||
      view.publicBoard.length < 4)
  )
    return false;
  return view.rows?.some(
    (row) =>
      row.availability === "available" &&
      (row.conditionalProbability ?? 0) > 0 &&
      (!combo || comboKey(row.combo) === comboKey(combo)),
  );
}

export function createViewer() {
  sessionStorage.setItem(viewerKey, crypto.randomUUID());
}

export function currentViewer() {
  try {
    return z.uuid().safeParse(sessionStorage.getItem(viewerKey)).data;
  } catch {
    return undefined;
  }
}

export function startPresentation(
  viewer: string,
  receive: (command: PresentationCommand) => void,
  stopped: (message: string) => void,
) {
  const controller = new AbortController();
  let timer: number | undefined;
  let token: string | undefined;
  let lastId: string | undefined;
  let ack: { id: string; status: Result } | undefined;

  function post(action: "poll" | "leave") {
    const leaving = action === "leave";
    return fetch("/api/research/presentation", {
      method: "POST",
      headers: {
        "x-riverline-session": token ?? "",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        viewer,
        action,
        ack: leaving || document.hidden ? undefined : ack,
      }),
      signal: leaving ? undefined : controller.signal,
      keepalive: leaving,
    });
  }
  function close() {
    if (controller.signal.aborted) return;
    controller.abort();
    window.clearTimeout(timer);
    window.removeEventListener("pagehide", close);
    if (currentViewer() === viewer) sessionStorage.removeItem(viewerKey);
    if (token)
      void post("leave").catch(() =>
        console.warn("无法通知研究服务结束演示。"),
      );
  }
  async function poll() {
    try {
      timer = undefined;
      token ??= (await connectAnalysis()).token;
      if (controller.signal.aborted) return;
      if (currentViewer() !== viewer) throw Error();
      const sent = document.hidden ? undefined : ack;
      const res = await post("poll");
      if (!res.ok) throw Error();
      const { active, command } = response.parse(await res.json());
      if (controller.signal.aborted) return;
      if (!active) {
        close();
        stopped("演示已结束，请检查本机 AI 授权后重新进入。");
        return;
      }
      if (sent && sent === ack) {
        ack = undefined;
        lastId = undefined;
      }
      if (!command && lastId) {
        close();
        stopped("本次定位已过期，请重新进入演示。");
        return;
      }
      if (command && command.id !== lastId) {
        lastId = command.id;
        ack = undefined;
        receive(command);
      }
      timer = window.setTimeout(poll, ack && !document.hidden ? 0 : 400);
    } catch {
      if (controller.signal.aborted) return;
      close();
      stopped("演示连接已断开，请检查本机 AI 授权后重新进入。");
    }
  }
  window.addEventListener("pagehide", close);
  void poll();
  return {
    close,
    acknowledge(id: string, status: Result) {
      if (controller.signal.aborted || id !== lastId || ack) return false;
      ack = { id, status };
      if (timer !== undefined && !document.hidden) {
        window.clearTimeout(timer);
        timer = window.setTimeout(poll, 0);
      }
      return true;
    },
  };
}

// Only the mounted panel can confirm its own data. Wait through a visible
// paint and cancel if the user changes the selection or the target is replaced.
export function usePresentationResult(
  presentation: Presentation | undefined,
  ready: boolean | undefined,
) {
  const finish = presentation?.finish;
  useEffect(() => {
    if (!finish || ready === undefined) return;
    if (!ready) {
      finish("failed");
      return;
    }
    let frame: number;
    function visible() {
      cancelAnimationFrame(frame);
      if (!document.hidden)
        frame = requestAnimationFrame(() => {
          frame = requestAnimationFrame(() => {
            if (!document.hidden) finish?.("shown");
          });
        });
    }
    visible();
    document.addEventListener("visibilitychange", visible);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [finish, ready]);
}
