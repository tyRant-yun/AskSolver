import { precisionLabel } from "./resident-precision-label";
import { restoreMenus } from "../../../contracts/solver/resident-menus";
import { useState } from "react";
import {TrialLibrary} from "./StudyFiles";
import { Dialog } from "../../shared/ui";
import type {
  ResidentStudyView,
} from "../../../runtime/engines/resident-flop";
import { residentRequest, type ResidentKey } from "./gpu-adapter";
import { rangeText } from "./range-text";
import { newStudyDraft } from "./study-draft";
import type { StudyDraft } from "./study-templates";
import "./ResidentTools.css";

type Saved = NonNullable<ResidentStudyView["saved"]>;
export function residentDraft(view: ResidentStudyView): StudyDraft {
  const c = view.configuration;
  const range = (s: number) =>
    rangeText(
      Object.fromEntries(
        Object.entries(c.ranges[s]).map(([h, w]) => [h, w * 10000]),
      ),
    );
  return {
    ...newStudyDraft,
    name: view.saved?.name ?? "GPU 翻牌研究",
    board: c.board.join(" "),
    pot: String(c.pot / 100),
    stack: String(c.stack / 100),
    oop: range(0),
    ip: range(1),
    streetMenus: restoreMenus(c),
    maxIterations: String(view.roundLimit),
    maxSeconds: "180",
  };
}
export function ResidentTools({
  view,
  onOpen,
  onEdit,
  onArchived,
  current,
  disabled,
}: {
  view: ResidentStudyView;
  onOpen: (key: ResidentKey) => void;
  onEdit: (draft: StudyDraft) => void;
  onArchived: () => void;
  current: Omit<Saved, "name" | "note">;
  disabled: boolean;
}) {
  const [mode, setMode] = useState<"open" | "save" | "more">();

  const [name, setName] = useState(
    view.saved?.name ?? "GPU · " + view.configuration.board.join(" "),
  );
  const [note, setNote] = useState(view.saved?.note ?? "");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const id = view.id,
    manifest = view.manifest;
  async function run(task: () => Promise<string>) {
    setBusy(true);
    setMessage("");
    try {
      setMessage(await task());
    } catch (e) {
      setMessage(String(e));
    } finally {
      setBusy(false);
    }
  }
  function show(m: typeof mode) {
    setMode(m);
    setMessage("");
  }
  return (
    <>
      <button className="resident-open" disabled={disabled || busy} onClick={() => show("open")}>
        打开研究
      </button>
      <button
        disabled={disabled || busy}
        onClick={() => onEdit(residentDraft(view))}
      >
        修改局面
      </button>
      <button disabled={disabled || busy} onClick={() => show("save")}>
        {view.rawStrategyOnly?"保存策略笔记":"保存研究"}
      </button>
      <button disabled={disabled || busy} onClick={() => show("more")}>
        更多
      </button>
      {mode && (
        <Dialog
          title={
            mode === "save"
              ? view.rawStrategyOnly ? "保存 GPU 策略源" : "保存 GPU 研究"
              : mode === "open"
                ? "打开研究"
                : "GPU 研究工具"
          }
          onClose={() => {
            if (!busy) setMode(undefined);
          }}
        >
          <section className="resident-tools">
            {mode === "open" && (
              <TrialLibrary openGpu={key=>{setMode(undefined);onOpen(key)}}/>
            )}
            {mode === "save" && (
              <>
                <label>
                  研究名称
                  <input
                    value={name}
                    maxLength={96}
                    onChange={(e) => setName(e.target.value)}
                  />
                </label>
                <label>
                  研究笔记
                  <textarea
                    rows={4}
                    maxLength={4000}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                </label>
                <button
                  disabled={!name.trim() || busy}
                  onClick={() =>
                    void run(async () => {
                      await residentRequest({
                        op: "save",
                        id,
                        manifest,
                        view: { name, note, ...current },
                      });
                      return view.rawStrategyOnly?"已保存策略笔记和当前位置":"已保存研究、笔记和当前位置";
                    })
                  }
                >
                  保存当前位置
                </button>
              </>
            )}
            {mode === "more" && (
              <>
                <a href="/solver/real?new=1">新建研究</a>
                <section>
                  <b>解的来源与能力</b>
                  <p>
                    {view.algorithm} · {view.rounds} 轮 ·{" "}
                    {view.nodes.toLocaleString()} 节点
                  </p>
                  <p>训练存储：{view.precision ? precisionLabel[view.precision.mode] : "回执未提供"}</p>
                  <p>半 NashConv {view.halfPct.toFixed(4)}% · GPU 检查值</p>
                  <p>
                    {view.evaluation
                      ? "固定策略 · 逐手 EV、公共牌报告、转河牌 EV 构成"
                      : "固定策略 · 逐手策略与权益"}
                  </p>
                  <small>存档 {id}</small>
                </section>
                {!view.evaluation?.studyDigest && <small>内置 AI 尚未连接这个 GPU 节点。若已有可正常打开的完整研究档，可直接从研究库打开；无需重新训练。</small>}
                {view.rawStrategyOnly&&!view.evaluation?.studyDigest&&<small>原始策略绑定新版 GPU；回退旧版前可生成完整研究，无需重新训练。</small>}
                {view.evaluation?.studyDigest && (
                  <a href={"/solver/real?offlineProfile=solutions&offlineStudy=study-" + view.evaluation.studyDigest}>
                    打开整树研究档
                  </a>
                )}
                {!view.evaluation?.studyDigest && view.evaluationState !== "unsupported" && (
                  <>
                    <button
                      disabled={busy}
                      onClick={() => void run(async () => {
                        await residentRequest({ op: "archive", id, manifest }, ({ rounds, limit }) =>
                          setMessage(rounds === limit ? "正在校验并登记整树研究档…" :
                            `正在归档整树 · ${rounds} / ${limit}`));
                        onArchived();
                        return "整树研究档已保存";
                      })}
                    >
                      归档整树 · S3 Full
                    </button>
                    <small>创建独立研究档，大树可能新增数 GiB。日常查看 EV 可直接使用节点求值。</small>
                  </>
                )}
                <button
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      const data = await residentRequest<{
                        folder: string;
                        bytes: number;
                      }>({ op: "export", id, manifest });
                      return (view.rawStrategyOnly?"策略源已导出到 ":"研究已导出到 ") + data.folder;
                    })
                  }
                >
                  {view.rawStrategyOnly?"导出策略源到本地工作区":"导出研究到本地工作区"}
                </button>
                <small>
                  包含原始策略和已生成的求值档，可能占用数 GiB 空间。
                </small>
              </>
            )}
            {message && <span role="status">{message}</span>}
          </section>
        </Dialog>
      )}
    </>
  );
}
