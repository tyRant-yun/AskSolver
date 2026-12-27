import { readRangeFile } from "./studio-analysis-source";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useProductLocale } from "../../i18n/product-locale";
import { CardText } from "./AgentCards";
import { previewSource, sourceCapabilities } from "./agent-client";
import {
  sourceInput,
  type SourceInput,
  type SourcePreview,
} from "./coach-source";
import { sourceSummary, priorDecisions } from "./coach-source-summary";
import { ReviewLink } from "./CoachDrill";
import { studyBoard } from "./range-text";
import type { SourceIntent } from "./coach-source-context";

export type LocalMaterial = {
  intent: SourceIntent;
  draft: string;
  ready?: { source: SourceInput; preview: SourcePreview };
};
export function CoachSourcePane({
  material,
  change,
  destination,
}: {
  material: LocalMaterial;
  change: (patch: Partial<Pick<LocalMaterial, "ready" | "draft">>) => void;
  destination: string;
}) {
  const { intent, ready } = material;
  const { locale } = useProductLocale();
  const en = locale === "en",
    t = (zh: string, eng: string) => (en ? eng : zh);
  const practice = intent.kind === "practice";
  const earlier=ready?.preview.packet.kind==="practice"?priorDecisions(ready.preview.packet.review,en):[];
  const [board, setBoard] = useState(
    !practice ? (intent.board?.join(" ") ?? "") : "",
  );
  const [file, setFile] = useState<File>();
  const boardFile=useRef<File | undefined>(undefined);
  const [attempt, retry] = useState(0);
  const [status, setStatus] = useState<
    "pending" | "missing" | "offline" | "invalid" | "changed" | "ready"
  >("pending");
  const prepared = useEffectEvent((data: LocalMaterial["ready"]) =>
    change({ ready: data }),
  );
  // An edit invalidates the preview synchronously. Never attach the previous
  // board while a new file read is running.
  function invalidate() {
    change({ ready: undefined });
    setStatus("pending");
  }
  useEffect(() => {
    const controller = new AbortController(),
      { signal } = controller;
    async function read() {
      let stage: "offline" | "invalid" = "offline";
      try {
        const caps = await sourceCapabilities(signal);
        signal.throwIfAborted();
        if (intent.kind === "practice" && !caps.practice) {
          setStatus("missing");
          return;
        }
        stage = "invalid";
        let source: SourceInput;
        if (intent.kind === "practice") {
          source = {
            kind: "practice",
            handId: intent.handId,
            decision: intent.decision,
          };
        } else {
          if (!file) {
            setStatus("ready");
            return;
          }
          if (file.size > 512 * 1024) throw Error("size");
          const attached=await readRangeFile(await file.text());
          signal.throwIfAborted();
          if(attached.board && boardFile.current!==file){
            const original=attached.board.join(" ");
            if(intent.receipt&&original!==board) {
              setStatus("changed");
              return;
            }
            boardFile.current=file;
            if(original!==board){
              setBoard(original);
              return;
            }
          }
          source = sourceInput.parse({
            kind: "range",
            json: attached.json,
            board: studyBoard(board),
          });
        }
        signal.throwIfAborted();
        const preview = await previewSource(source, signal);
        signal.throwIfAborted();
        if (intent.receipt && preview.receipt !== intent.receipt) {
          setStatus("changed");
          return;
        }
        setStatus("ready");
        prepared({ source, preview });
      } catch {
        if (!signal.aborted) setStatus(stage);
      }
    }
    const handle = window.setTimeout(
      () => void read(),
      practice || !file ? 0 : 220,
    );
    return () => {
      window.clearTimeout(handle);
      controller.abort();
    };
  }, [intent, attempt, practice, board, file]);
  const question = practice
    ? t(
        "根据我当时可见的信息，为什么会有这些选择？若证据不足请说明。",
        "Explain my options with the information available at the time. State any limits.",
      )
    : t(
        "解释公共牌和双方阻断如何改变这份条件范围，不假定行动 EV。",
        "Explain how board and hand conflicts affect these conditional ranges without assuming an EV.",
      );
  const messages = {
    pending: t("正在本机核对…", "Checking locally…"),
    offline: t(
      "教练服务未连接或当前页面未获授权。",
      "The coach service is unavailable or access is disabled.",
    ),
    missing: t(
      "当前版本尚未接通练习教学。",
      "Practice review is unavailable in this build.",
    ),
    invalid: practice
      ? t(
          "无法核实该步。请从已结束的练习中选择本人的决定。",
          "Choose one of your own decisions from a completed hand.",
        )
      : t(
          "请核对快照版本、行动、筹码及 3 至 5 张不同的公共牌。文件上限 512 KiB，阻断后双方须仍有相容组合。",
          "Check snapshot version, actions, stacks and 3–5 distinct board cards. Limit 512 KiB. At least one pair must remain compatible.",
        ),
    changed: t(
      "材料与原回执不符。请回到原工作区或选择原快照。",
      "The receipt changed. Reopen the original workspace or select the original snapshot.",
    ),
    ready: "",
  };
  return (
    <section className="rl-coach-source" data-coach-source={intent.kind}>
      <p>
        {practice
          ? t(
              "仅核对本人这次决定和此前的公开信息。",
              "Review only your decision and its public prefix.",
            )
          : t(
              "打开 Range Studio 快照。带牌面快照会填入公共牌，请核对后提问。",
              "Choose a Range Studio snapshot. Check the supplied board or enter one.",
            )}
      </p>
      {!practice && (
        <>
          <label>
            {t("公共牌", "Board")}
            <input
              type="text"
              placeholder="Ac 9h 7d"
              value={board}
              maxLength={24}
              readOnly={!!intent.receipt}
              onChange={(e) => {
                invalidate();
                boardFile.current=file;
                setBoard(e.target.value);
              }}
            />
          </label>
          <label>
            {t("范围快照", "Range snapshot")}
            <input
              type="file"
              accept=".json,application/json"
              onChange={(e) => {
                invalidate();
                setFile(e.target.files?.[0]);
                retry((n) => n + 1);
              }}
            />
          </label>
        </>
      )}
      <div role="status">{messages[status]}</div>
      {!["ready", "pending", "missing"].includes(status) && (
        <button
          type="button"
          onClick={() => {
            invalidate();
            retry((n) => n + 1);
          }}
        >
          {t("重新核对", "Recheck")}
        </button>
      )}
      {ready && (
        <>
          <div data-source-read className="rl-coach-read">
            <b>{t("本机核实", "Verified locally")}</b>
            <div>
              <CardText text={sourceSummary(ready.preview.packet, en)} />
            </div>
            {earlier.length>0&&<details data-public-prefix>
              <summary>{t("此前公开行动","Prior public actions")} · {earlier.length}</summary>
              {earlier.map(row=><div key={row}>{row}</div>)}
            </details>}
            {ready.preview.packet.kind==="practice"&&!("offline" in ready.preview.packet.review)&&
              <ReviewLink target={ready.preview.packet.review}/>}
            <details>
              <summary>{t("查看回执", "View receipt")}</summary>
              {ready.preview.packet.kind === "range" && (
                <div>Range Studio · {ready.preview.packet.snapshotId}</div>
              )}
              <code>SHA-256 · {ready.preview.receipt}</code>
            </details>
          </div>
          <button type="button" onClick={() => change({ draft: question })}>
            {t("填入示例问题", "Use sample question")}
          </button>
        </>
      )}
      <p className="rl-tutor-muted">
        {t(
          "预览只在本机进行。发送时，",
          "The preview stays local. When you send, ",
        )}
        {destination || t("所选模型", "the selected provider")}
        {practice
          ? t(
              " 会收到问题、本人手牌、公开前缀和单步依据。",
              " receives your question, hand, public prefix and decision evidence.",
            )
          : t(
              " 会收到问题、公共牌、牌局条件和汇总权重。原始组合和文件名留在本机。",
              " receives your question, board, game conditions and aggregate weights. Individual entries and file names stay local.",
            )}
        {t(
          "不附带当前研究、对话历史或记忆。",
          " No active study, prior chat or memory is attached.",
        )}
      </p>
    </section>
  );
}
