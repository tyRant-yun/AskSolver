import { createContext, useEffect } from "react";
import { z } from "zod";
import { handClass,harnessVersion,harnessNodeIdentity,presentationPanel,presentationTarget,type HarnessNodeIdentity } from "../../../contracts/research-harness";
import type {Focus} from "./research-focus";
import type { ArchivedStudyView, OfflineTurnView } from "../../../contracts/solver/offline-turn-source";
import { comboHand, comboKey } from "./workbench-data";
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
  hand: handClass.optional(),
  combo: z
    .string()
    .regex(/^(?:[AKQJT2-9][shdc]){2}$/i)
    .optional(),
  panel: presentationPanel,
  comparison: comparison.optional(),
  proofTarget:presentationTarget.optional(),
}).superRefine((command,ctx)=>{
  if(command.hand&&(command.combo||(command.panel!=="strategy"&&command.panel!=="lineage")))
    ctx.addIssue({code:"custom",message:"Invalid matrix selection"});
  const p=command.proofTarget;
  if(p&&(command.study!=="study-"+p.identity.studyId||command.panel!==p.panel||
    command.seat!==p.identity.seat||command.hand!==p.hand||command.combo!==p.combo||p.querySha256!==undefined))
    ctx.addIssue({code:"custom",message:"Presentation source claim does not match command"});
});
const response = z.object({ active: z.boolean(), command: target.nullable() });
export type PresentationCommand = z.infer<typeof target>;
type Result = "shown" | "failed";
// Local only. Never serialize previous metrics into a command or an ACK.
export const VisibleArchive = createContext<{current?: ArchivedStudyView} | null>(null);
export type Presentation = PresentationCommand & {
  previousValues?: ArchivedStudyView;
  /** Physical path from an explicit history click, separate from menu indices. */
  expectedPath?: Focus["path"];
  /** Derived independently from the actual loaded archive, never from a model or command claim. */
  loadedIdentity?:HarnessNodeIdentity;
  invalidateProof?:()=>void;
  finish?: (status: Result,actual?:z.infer<typeof presentationTarget>) => void;
};

export type ActualPresentation=z.infer<typeof presentationTarget>;

// The real archived view carries physical path, manifest identity, source
// metadata, actor/seat and evaluated/deferred capability. Derive; do not echo
// the requested proof. Root board is actual visible board minus actual deals.
export function loadedHarnessIdentity(view:OfflineTurnView|undefined):HarnessNodeIdentity|undefined {
  if(view?.nonterminalEv!=="ARCHIVED"||view.player===undefined)return;
  const study=view.study;
  const lazy=study.profile==="fixed-policy-lazy/1";
  if(lazy&&!["ready","deferred","equity-ready"].includes(String(study.valueStatus)))return;
  const deals=study.path.filter(x=>typeof x==="string").length;
  return harnessNodeIdentity.safeParse({
    version:harnessVersion,studyId:view.identity,gameId:study.gameId,contextId:study.contextId,
    archiveKind:lazy?(study.policyLayout??"policy-lossless-1"):"legacy-valued",rootBoard:view.publicBoard.slice(0,view.publicBoard.length-deals),
    board:view.publicBoard,kind:view.kind,actor:view.actor??null,seat:view.player,path:study.path,actions:study.actions,
    scope:study.scope,encoding:study.lockReference?.encoding,
    valueAvailability:lazy?(study.valueStatus==="ready"?"fixed-policy-ready":"deferred"):study.valueStatus==="stored-deferred"?"stored-deferred":"archived-ready",
    evaluatorSha256:lazy&&study.valueStatus==="ready"?study.evaluation?.evaluatorSha256:null,
  }).data;
}
const same = (a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
export function matchesProofFocus(focus:Focus|null,actual:ActualPresentation) {
  const i=actual.identity;
  return !!focus&&focus.studyId===i.studyId&&same(focus.path,i.path)&&
    focus.seat===i.seat&&focus.panel===actual.panel&&
    (actual.combo ? !!focus.combo && comboKey(focus.combo)===comboKey(actual.combo) &&
      (!focus.hand || focus.hand===comboHand(actual.combo)) :
      !focus.combo && focus.hand===actual.hand);
}
/** Construct a receipt only from independent loaded identity AND the panel's
 * verified actual selection. An unsupported filter is never acknowledged. */
export function actualPresentation(
  requested:ActualPresentation,loaded:HarnessNodeIdentity|undefined,
  selection: {panel:Presentation["panel"];hand?:string;combo?:string}|undefined,
):ActualPresentation|undefined {
  if(!loaded||!selection||requested.querySha256!==undefined)return;
  if(!requested.combo && (selection.combo || selection.hand!==requested.hand))return;
  if(requested.combo && (!selection.combo || comboKey(selection.combo)!==comboKey(requested.combo)))return;
  const parsed=presentationTarget.safeParse({
    identity:loaded,panel:selection.panel,
    ...(requested.hand?{hand:selection.hand}:{}),
    ...(requested.combo!==undefined?{combo:selection.combo}:{}),
  });
  const expected=presentationTarget.safeParse(requested);
  if(!parsed.success||!expected.success||requested.combo!==undefined&&parsed.data.combo===undefined||
    !same(parsed.data,expected.data))return;
  return parsed.data;
}
// The player can take control of an independently matched strategy while
// a cold EV display is still loading. This path only cancels a presentation,
// never supplies its proof or confirms a value as ready.
export function canTakeOverPresentation(view:ArchivedStudyView|undefined, command:Presentation) {
  if (matchesPresentation(view,command)) return true;
  if (!view || command.panel!=="ev" || view.actor!==view.player ||
      !matchesPresentation(view,{...command,panel:"strategy",proofTarget:undefined})) return false;
  const loaded=loadedHarnessIdentity(view);
  if (!loaded || (loaded.valueAvailability!=="deferred" && loaded.valueAvailability!=="stored-deferred")) return false;
  const expected=command.proofTarget?.identity;
  if (!expected) return true;
  const ready=loaded.valueAvailability==="deferred" ? "fixed-policy-ready" : "archived-ready";
  return expected.valueAvailability===ready &&
    same(loaded,{...expected,valueAvailability:loaded.valueAvailability,evaluatorSha256:null});
}

export function matchesPresentation(
  view: OfflineTurnView | undefined,
  { study, initialPath, seat, combo, hand, panel, comparison,proofTarget, expectedPath }: Presentation,
) {
  if (
    view?.nonterminalEv !== "ARCHIVED" ||
    view.key !== study ||
    view.path.join(".") !== initialPath ||
    (expectedPath && !same(view.study.path, expectedPath)) ||
    (seat !== undefined && view.player !== seat)
  )
    return false;
  if(proofTarget&&(!same(loadedHarnessIdentity(view),proofTarget.identity)||proofTarget.querySha256!==undefined))return false;
  // The pre-split host has only reports. Newer policy readers may expose
  // conditional strategy while never supporting EV attribution.
  const capabilities = (view.study as {reportCapabilities?: {
    chance:boolean; evBreakdown:boolean;
  }}).reportCapabilities;
  if (panel === "report")
    return (
      view.kind === "chance" && (capabilities?.chance ?? view.study.reports) &&
      !hand && !combo && !comparison
    );
  if (
    view.kind !== "decision" ||
    view.actor == null || view.player == null ||
    (view.actor !== view.player && (panel !== "strategy" || seat !== view.player || !!comparison)) ||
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
    (!(capabilities?.evBreakdown ?? view.study.reports) || (["deferred","stored-deferred","equity-ready"].includes(String(view.study.valueStatus))) ||
      view.study.scope !== "complete-tree" ||
      view.publicBoard.length < 4)
  )
    return false;
  return view.rows?.some(
    (row) =>
      row.availability === (view.actor === view.player ? "available" : "not-actor") &&
      (row.conditionalProbability ?? 0) > 0 &&
      (!hand || comboHand(row.combo) === hand) &&
      (!combo || comboKey(row.combo) === comboKey(combo)),
  );
}

export function previousPresentationValues(
  view: ArchivedStudyView | undefined, focus: Focus | null, command: PresentationCommand,
) {
  if (!view || !focus || focus.panel !== "strategy" || command.panel !== "strategy" ||
      focus.studyId !== view.identity || !same(focus.path, view.study.path) ||
      focus.seat !== view.player || (command.seat ?? view.actor) !== view.player ||
      (command.hand && command.hand !== focus.hand) ||
      (focus.combo ? comboKey(focus.combo) : null) !== (command.combo ? comboKey(command.combo) : null) ||
      !["ready", "equity-ready", "stored-ready"].includes(String(view.study.valueStatus)) ||
      !matchesPresentation(view, {...command, proofTarget: undefined})) return;
  return view;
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
  selection?:{panel:Presentation["panel"];hand?:string;combo?:string},
) {
  const finish = presentation?.finish;
  const proof=presentation?.proofTarget;
  const actual=proof?actualPresentation(proof,presentation?.loadedIdentity,selection):undefined;
  const actualKey=JSON.stringify(actual);
  useEffect(() => {
    if (!finish || ready === undefined) return;
    if (!ready || (proof&&!actual)) {
      finish("failed");
      return;
    }
    let frame: number;
    function visible() {
      cancelAnimationFrame(frame);
      if (!document.hidden)
        frame = requestAnimationFrame(() => {
          frame = requestAnimationFrame(() => {
            if (!document.hidden) finish?.("shown",actual);
          });
        });
    }
    visible();
    document.addEventListener("visibilitychange", visible);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [finish, ready,actualKey]);
}
