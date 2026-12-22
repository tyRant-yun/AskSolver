import { useState } from "react";
import { Dialog, Board } from "../../shared/ui";
import type {
  ResidentCatalog,
  ResidentStudyView,
} from "../../../runtime/engines/resident-flop";
import { residentRequest, type ResidentKey } from "./ResidentFlopPanel";
import { rangeText } from "./range-text";
import { newStudyDraft } from "./study-draft";
import type { StudyDraft } from "./study-templates";
import "./ResidentTools.css";

type Saved = NonNullable<ResidentStudyView["saved"]>;
export function residentDraft(view: ResidentStudyView): StudyDraft {
  const c = view.configuration;
  const menu = (street: string) =>
    c.streetMenus[street].map(({ bet, raise }) => ({
      bet,
      raise: raise
        ? raise
            .split(",")
            .map((token) => "@1:" + token)
            .join(",")
        : "",
    }));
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
    streetMenus: {
      flop: menu("flop"),
      turn: menu("turn"),
      river: menu("river"),
    },
    maxIterations: String(view.roundLimit),
    maxSeconds: "180",
  };
}
export function ResidentTools({
  view,
  onOpen,
  onEdit,
  current,
  disabled,
}: {
  view: ResidentStudyView;
  onOpen: (key: ResidentKey) => void;
  onEdit: (draft: StudyDraft) => void;
  current: Omit<Saved, "name" | "note">;
  disabled: boolean;
}) {
  const [mode, setMode] = useState<"open" | "save" | "more">();
  const [list, setList] = useState<ResidentCatalog>();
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
    if (m === "open")
      void run(async () => {
        setList(await residentRequest<ResidentCatalog>({ op: "catalog" }));
        return "";
      });
  }
  return (
    <>
      <button disabled={disabled || busy} onClick={() => show("open")}>
        打开研究
      </button>
      <button
        disabled={disabled || busy}
        onClick={() => onEdit(residentDraft(view))}
      >
        修改局面
      </button>
      <button disabled={disabled || busy} onClick={() => show("save")}>
        保存研究
      </button>
      <button disabled={disabled || busy} onClick={() => show("more")}>
        更多
      </button>
      {mode && (
        <Dialog
          title={
            mode === "save"
              ? "保存 GPU 研究"
              : mode === "open"
                ? "打开 GPU 研究"
                : "GPU 研究工具"
          }
          onClose={() => {
            if (!busy) setMode(undefined);
          }}
        >
          <section className="resident-tools">
            {mode === "open" && (
              <>
                {list
                  ?.filter((entry) => entry.compatible)
                  .map((entry) => (
                    <button
                      type="button"
                      key={entry.id}
                      aria-current={entry.id === id}
                      onClick={() => {
                        if (entry.saved)
                          try {
                            localStorage.setItem(
                              "riverline.gpu.path." + entry.id,
                              JSON.stringify(entry.saved.path),
                            );
                          } catch {}
                        setMode(undefined);
                        onOpen({ id: entry.id, manifest: entry.manifest });
                      }}
                    >
                      <Board cards={entry.board} small />
                      <span>
                        {entry.saved?.name ??
                          entry.algorithm + " · " + entry.rounds + " 轮"}
                        <small>
                          {new Date(entry.mtimeMs).toLocaleString()} ·{" "}
                          {entry.pot / 100} bb
                        </small>
                      </span>
                    </button>
                  ))}
                <a href="/solver/real">打开其他研究</a>
              </>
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
                      return "已保存研究、笔记和当前位置";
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
                  <p>半 NashConv {view.halfPct.toFixed(4)}% · GPU 检查值</p>
                  <p>
                    {view.evaluation
                      ? "固定策略 · 逐手 EV、公共牌报告、转河牌 EV 构成"
                      : "固定策略 · 逐手策略与权益"}
                  </p>
                  <small>存档 {id}</small>
                </section>
                {view.evaluation?.studyDigest && (
                  <a href={"/solver/real?offlineProfile=solutions&offlineStudy=study-" + view.evaluation.studyDigest}>
                    打开整树研究档 · S2
                  </a>
                )}
                <button
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      const data = await residentRequest<{
                        folder: string;
                        bytes: number;
                      }>({ op: "export", id, manifest });
                      return "研究已导出到 " + data.folder;
                    })
                  }
                >
                  {busy ? "正在复制研究档…" : "导出研究到本地工作区"}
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
