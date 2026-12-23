import type { GpuPlan } from "../../../contracts/solver/gpu-preflight";
import { useState } from "react";
import type { ResidentStudyView } from "../../../runtime/engines/resident-flop";
import type { TurnPath } from "../../../contracts/solver/turn";
import {
  HuCrossFlopReport,
  type ResidentComparison,
} from "./HuCrossFlopReport";
import {
  residentRequest,
  residentSettings,
  residentRanges,
  type ResidentKey,
} from "./gpu-adapter";
import { residentDraft } from "./ResidentTools";
import { actionComposition } from "./workbench-data";
import { actionLabel } from "./action-label";
import { studyBoard } from "./range-text";

type Context = { view: ResidentStudyView; path: TurnPath };
function ExtraBoards({
  view,
  refresh,
}: {
  view: ResidentStudyView;
  refresh: () => void;
}) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const [prepared, setPrepared] = useState(false);
  const [values, setValues] = useState(false);
  async function run() {
    setBusy(true);
    let completed = 0;
    try {
      const boards = text
        .trim()
        .split(/[;；\n]+/)
        .map((s) => studyBoard(s.trim()));
      if (
        !boards.length ||
        boards.length > 4 ||
        boards.some((b) => b.length !== 3) ||
        new Set(boards.map((b) => b.slice().sort().join(""))).size !==
          boards.length
      )
        throw Error("请输入 1 到 4 个不同的翻牌，每行三张。");
      const draft = residentDraft(view),
        originalRanges = residentRanges(draft);
      const info = [];
      const existing = await residentRequest<
        Awaited<ReturnType<ResidentComparison["sources"]>>
      >({ op: "flops", id: view.id, manifest: view.manifest });
      for (const board of boards) {
        const key = board.slice().sort().join("");
        if (
          existing.sources.some((s) => s.board.slice().sort().join("") === key)
        )
          throw Error(board.join(" ") + " 已有可比较的解。");
        const request = residentSettings(
          { ...draft, board: board.join(" ") },
          view.roundLimit,
          view.cap,
          view.algorithm === "DCFR",
          view.targetHalfPct?.toString() ?? "",
        );
        const plan = await residentRequest<GpuPlan>({ op: "plan", request });
        if (!plan.supported) throw Error(board.join(" ") + " 显存不足");
        info.push(board.join(" ") + " · " + Math.ceil(plan.resources.find(resource => resource.kind === "vram")!.requiredBytes / 2 ** 20) + " MiB");
        if (!prepared) continue;
        const session = await residentRequest<ResidentKey>(
          { op: "solve", request, originalRanges },
          (p) =>
            setMessage(
              board.join(" ") + " · 求解 " + p.rounds + " / " + p.limit,
            ),
        );
        if (values)
          await residentRequest(
            { op: "evaluate", id: session.id, manifest: session.manifest },
            (p) =>
              setMessage(
                board.join(" ") + " · EV " + p.rounds + " / " + p.limit,
              ),
          );
        completed++;
      }
      setMessage(
        prepared ? "已完成 " + completed + " 个翻牌" : info.join("　"),
      );
      setPrepared(!prepared);
    } catch (e) {
      setMessage(String(e));
      setPrepared(false);
    } finally {
      setBusy(false);
      if (completed) refresh();
    }
  }
  return (
    <details>
      <summary>补算翻牌 · GPU</summary>
      <div className="hu-report-options">
        <textarea
          aria-label="GPU 补算牌面"
          placeholder="每行一个翻牌，最多 4 面"
          value={text}
          disabled={busy}
          onChange={(e) => {
            setPrepared(false);
            setText(e.target.value);
          }}
        />
        <label>
          <input
            type="checkbox"
            checked={values}
            disabled={busy}
            onChange={(e) => setValues(e.target.checked)}
          />
          同时生成 EV 与报告
        </label>
        <button disabled={!text.trim() || busy} onClick={() => void run()}>
          {prepared ? "按顺序补算" : "预检牌面"}
        </button>
        <span role="status">{message}</span>
      </div>
    </details>
  );
}
export function ResidentFlops({ view, path }: Context) {
  const { id, manifest, position } = view;
  const source: ResidentComparison = {
    anchor: { id, contentHash: manifest },
    sources: () => residentRequest({ op: "flops", id, manifest }),
    supplement: (refresh) => <ExtraBoards view={view} refresh={refresh} />,
    async compare(keys, line, cancelled) {
      const route = line ? path : [];
      const rows = [];
      let reference: ResidentStudyView["position"] | undefined;
      for (const item of keys) {
        if (cancelled()) throw Error("已取消");
        const v = await residentRequest<ResidentStudyView>({
          op: "study",
          id: item.solution.id,
          manifest: item.solution.contentHash,
          path: route,
        });
        const p = v.position,
          actor = p.actor;
        if (
          v.manifest !== item.solution.contentHash ||
          p.board.join("") !== item.board.join("") ||
          actor === null ||
          p.kind !== "decision" ||
          (reference &&
            (actor !== reference.actor ||
              JSON.stringify(p.actions) !== JSON.stringify(reference.actions) ||
              JSON.stringify(p.context) !== JSON.stringify(reference.context)))
        )
          throw Error("所选牌面行动线不一致");
        if (!p.absoluteReach) continue;
        reference = p;
        const equity = p.rows[actor].reduce(
          (n, r) => n + (r.equity ?? 0) * r.conditionalProbability,
          0,
        );
        rows.push({
          ...item,
          coverage: item.coverage * p.absoluteReach,
          reach: p.absoluteReach,
          potBb: p.context.potBb,
          eq: p.equityUnavailable ? null : equity,
          ev: v.evaluation?.ev[actor] ?? null,
          frequencies: p.actions.map((_, i) => {
            const x = actionComposition(p.rows[actor], [i]);
            return x.totalMass && x.selectedMass !== null
              ? x.selectedMass / x.totalMass
              : null;
          }),
        });
      }
      if (!reference || reference.actor === null)
        throw Error("所选牌面均未到达此行动线");
      return {
        rows,
        actions: reference.actions,
        actor: reference.actor,
        sizeContext: reference.context,
        line:
          route
            .map((step, i) => {
              const col = position.history[i];
              return step.kind === "action" && col
                ? actionLabel(col.actions[step.index], col.context)
                : "";
            })
            .join(" → ") || undefined,
      };
    },
  };
  return (
    <>
      {!view.hasOriginalRanges && (
        <small>旧档仅保留翻牌后范围。补算与比较以该固定范围为起点。</small>
      )}
      <HuCrossFlopReport
        currentBoard={position.board}
        currentFlopPath={path}
        evScale={1}
        resident={source}
      />
    </>
  );
}
