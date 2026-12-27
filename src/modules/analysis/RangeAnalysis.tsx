import { useEffect, useMemo, useRef, useState } from "react";
import { allCombos } from "../study/domain";
import { studyBoard } from "./range-text";
import type { AnalysisTask } from "./studio-analysis.worker";
import type { RangeSnapshot } from "./studio-snapshot";
import type { RangePair } from "./studio-equity";
import { tr, sceneError, type SceneStep } from "./studio-scene";
import { makeAnalysisSource } from "./studio-analysis-source";
import {
  analysisError,
  useRangeAnalysis,
  type AnalysisRow,
} from "./useRangeAnalysis";
import {
  HoldingRows,
  Overview,
  percentage,
  delta,
} from "./RangeAnalysisReport";
import base from "./RangeScenarios.module.css";
import css from "./RangeAnalysis.module.css";

const boards = ["Ac 9h 7d", "Jh Th 8c", "Ks 6c 6h", "7d 5d 2d"];
type Props = {
  step: SceneStep;
  last?: RangeSnapshot;
  compare?: { name: string; snapshot: RangeSnapshot };
  initial: string;
  useBoard?: (text: string) => void;
  close: () => void;
  transfer: boolean;
  download: (data: unknown, filename: string) => void;
  practice?: (data: {snapshot:string;board:string}) => void;
};
const onlyRanges = ({ oop, ip }: RangeSnapshot): RangePair => ({ oop, ip });
const different = (s: RangeSnapshot, b: RangeSnapshot) =>
  allCombos.some(
    (k) =>
      (s.oop[k] ?? 0) !== (b.oop[k] ?? 0) || (s.ip[k] ?? 0) !== (b.ip[k] ?? 0),
  );

function TextureRows({
  rows,
  select,
}: {
  rows: AnalysisRow[];
  select: (s: string) => void;
}) {
  return (
    <section className={css.textures}>
      <div className={css.headline}>
        <h3>{tr("代表翻牌", "Flop textures")}</h3>
        <span>
          {tr(
            "分别枚举，不作全局平均",
            "Separate enumerations, not an aggregate",
          )}
        </span>
      </div>
      <table className={css.table}>
        <thead>
          <tr>
            <th>{tr("公牌", "Board")}</th>
            <th>OOP EQ</th>
            <th>IP EQ</th>
            <th>{tr("OOP 坚果", "OOP nuts")}</th>
            <th>{tr("IP 坚果", "IP nuts")}</th>
            <th>Δ OOP EQ</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const key = row.board.join(" ");
            if (row.type === "error")
              return (
                <tr key={key} data-board-result>
                  <th>{key}</th>
                  <td colSpan={5}>{analysisError(row.error)}</td>
                </tr>
              );
            const r = row.report;
            if (r.method !== "enumerated-showdown") return null;
            return (
              <tr key={key} data-board-result>
                <th>
                  <button type="button" onClick={() => select(key)}>
                    {key}
                  </button>
                </th>
                <td data-side="oop">{percentage(r.oop.equity)}</td>
                <td data-side="ip">{percentage(r.ip.equity)}</td>
                <td>{percentage(r.oop.nuts)}</td>
                <td>{percentage(r.ip.nuts)}</td>
                <td>
                  {row.previous
                    ? delta(r.oop.equity, row.previous.oop.equity)
                    : "—"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p>
        {tr(
          "点击牌面查看逐手权益和阻断。— 表示没有对照或对照不相容。",
          "Choose a board for combo equity and blockers. — means no compatible comparison.",
        )}
      </p>
    </section>
  );
}

export function RangeAnalysis({
  step,
  last,
  compare,
  initial,
  close,
  useBoard,
  transfer,
  download,
  practice,
}: Props) {
  const s = step.snapshot;
  const modal = useRef<HTMLDialogElement>(null);
  const choices = useMemo(() => {
    const rows = [];
    if (compare)
      rows.push({ key: "saved", label: compare.name, s: compare.snapshot });
    if (different(s, step.baseline))
      rows.push({
        key: "base",
        label: tr("生成时", "Generated"),
        s: step.baseline,
      });
    if (last && different(s, last))
      rows.push({ key: "last", label: tr("上一步", "Previous step"), s: last });
    return rows;
  }, [s, last, step.baseline, compare]);
  const [reference, change] = useState(choices[0]?.key ?? "none");
  const prior = choices.find((x) => x.key === reference);
  const [text, setText] = useState(initial);
  const [request, run] = useState<{ value: string; many: boolean } | undefined>(
    { value: initial, many: false },
  );
  const [notice, notify] = useState("");
  const [exporting, block] = useState(false);
  const current = useMemo(() => {
    if (!request || request.value !== text) return {};
    try {
      const cards = studyBoard(text);
      if (cards.length > 0 && cards.length < 3)
        throw Error("range-analysis-board");
      const task: AnalysisTask = {
        pair: onlyRanges(s),
        previous: prior ? onlyRanges(prior.s) : undefined,
        boards: request.many ? boards.map((b) => b.split(" ")) : [cards],
      };
      return { task };
    } catch {
      return { invalid: analysisError("range-analysis-board") };
    }
  }, [s, text, prior, request]);
  const state = useRangeAnalysis(current.task);
  const waiting = !!current.task && !state.done;
  const row = request?.many ? undefined : state.rows[0];
  const result = row?.type === "result" ? row : undefined;
  const error =
    current.invalid ||
    state.failure ||
    (row?.type === "error" ? analysisError(row.error) : "");
  const canUse = !!result?.board.length && !exporting && !waiting;
  const launch = (value: string, many = false) => {
    setText(value);
    notify("");
    run({ value, many });
  };
  useEffect(() => {
    const el = modal.current!;
    el.showModal();
    return () => el.close();
  }, []);
  async function handoff(toPractice = false) {
    if (!canUse || !transfer || !result) return;
    block(true);
    try {
      const data = await makeAnalysisSource(s, result.board);
      if (!modal.current?.open) return;
      if (toPractice && practice) practice({snapshot:JSON.stringify(data.snapshot),board:data.board.join(" ")});
      else {
        download(
          data,
          "AskSolver-HU-board-" +
            s.table +
            "-" +
            data.identity.slice(0, 8) +
            "-" +
            s.stackCbb / 100 +
            "bb.json",
        );
        notify(
          tr(
            "已导出。可在教练或指定局面的范围快照处打开。",
            "Exported. Open as a range snapshot in Coach or Practice a spot.",
          ),
        );
      }
    } catch (e) {
      notify(sceneError(e));
    } finally {
      block(false);
    }
  }
  const selected = result?.report;
  return (
    <dialog
      ref={modal}
      aria-label={tr("范围分析", "Range analysis")}
      className={base.dialog + " " + css.dialog}
      onCancel={(e) => {
        e.preventDefault();
        e.stopPropagation();
        close();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <header className={base.top}>
        <h2>{tr("范围分析", "Range analysis")}</h2>
        <span>
          {s.table} · {s.seats.oop} / {s.seats.ip} · {s.potCbb / 100} bb
        </span>
        <div className={base.row}>
          <button type="button" onClick={close}>
            {tr("返回编辑", "Back to editor")}
          </button>
        </div>
      </header>
      <section className={css.menu}>
        <label>
          {tr("公牌", "Board")}
          <input
            aria-label={tr("分析公牌", "Analysis board")}
            value={text}
            placeholder={tr("留空看翻前权益", "Empty for preflop")}
            maxLength={32}
            onChange={(e) => {
              setText(e.target.value);
              run(undefined);
              notify("");
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                launch(text);
              }
            }}
          />
        </label>
        <button type="button" onClick={() => launch(text)} disabled={exporting}>
          {tr("计算", "Calculate")}
        </button>
        <button
          type="button"
          onClick={() => launch("", true)}
          disabled={exporting}
        >
          {tr("比较代表翻牌", "Compare flops")}
        </button>
        {choices.length > 0 && (
          <label>
            {tr("对照", "Reference")}
            <select
              aria-label={tr("分析对照", "Analysis reference")}
              value={reference}
              onChange={(e) => {
                notify("");
                change(e.target.value);
              }}
            >
              <option value="none">{tr("不对照", "None")}</option>
              {choices.map((x) => (
                <option key={x.key} value={x.key}>
                  {x.label} · {x.s.seats.oop}/{x.s.seats.ip}
                </option>
              ))}
            </select>
          </label>
        )}
        {waiting && (
          <button
            type="button"
            onClick={() => {
              notify(tr("计算已取消。", "Calculation stopped."));
              run(undefined);
            }}
          >
            {tr("取消计算", "Cancel")}
          </button>
        )}
      </section>
      <div className={css.content}>
        {error ? (
          <p className={base.error} role="alert">
            {error}
          </p>
        ) : null}
        {waiting && (
          <p role="status">
            {tr("正在计算 ", "Computing ")}
            {state.progress}
          </p>
        )}
        {!request && (
          <p>
            {tr(
              "输入 3–5 张公共牌，或留空估算翻前权益。",
              "Enter a 3–5 card board, or leave blank for a preflop estimate.",
            )}
          </p>
        )}
        {request?.many && <TextureRows rows={state.rows} select={launch} />}
        {selected && result && (
          <div className={css.columns}>
            <section>
              <Overview
                report={selected}
                source={s}
                previous={result.previous}
                before={tr("相对", "vs ") + (prior?.label ?? "")}
              />
              {result.priorError && (
                <p className={base.error}>
                  {tr("对照未计算 · ", "No comparison · ") +
                    analysisError(result.priorError)}
                </p>
              )}
            </section>
            <section>
              {selected.method === "enumerated-showdown" ? (
                <HoldingRows
                  key={selected.board.join(" ")}
                  report={selected}
                  source={s}
                />
              ) : (
                <>
                  <h3>{tr("查看牌面影响", "Explore the board")}</h3>
                  <p>
                    {tr(
                      "抽样使用双方相容组合的联合权重，固定种子便于复查。选择一张翻牌纹理，查看双方权益、当前坚果与每手阻断。",
                      "Sampling uses joint weights of compatible holdings and a fixed seed. Choose a flop to inspect exact equity, current nuts and individual blockers.",
                    )}
                  </p>
                  <div className={css.quick}>
                    {boards.map((b, i) => (
                      <button type="button" key={b} onClick={() => launch(b)}>
                        <b>{b}</b>
                        <span>
                          {
                            [
                              tr("A 高彩虹", "Ace-high rainbow"),
                              tr("连张双色", "Connected two-tone"),
                              tr("对子", "Paired"),
                              tr("单色", "Monotone"),
                            ][i]
                          }
                        </span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </section>
          </div>
        )}
      </div>
      <footer className={css.bottom}>
        <p>
          {notice ||
            (!transfer
              ? tr(
                  "有费条件仅供建模。先在编辑页允许无抽水副本。",
                  "Enable an unraked copy in the editor to export.",
                )
              : tr(
                  "仅作范围研究。交接原始双方范围与公牌，不含 EV、答案或策略。",
                  "Range study only. Transfers unblocked ranges and board. No EV, answers or policy.",
                ))}
        </p>
        {useBoard && (
          <button
            type="button"
            disabled={!canUse}
            onClick={() => {
              if (result) useBoard(result.board.join(" "));
            }}
          >
            {tr("使用此牌面", "Use this board")}
          </button>
        )}
        <button
          type="button"
          disabled={!canUse || !transfer}
          onClick={() => void handoff()}
        >
          {tr("导出带牌面快照", "Export with board")}
        </button>
        {practice && (
          <button
            type="button"
            className={base.primary}
            disabled={!canUse || !transfer}
            onClick={() => void handoff(true)}
          >
            {tr("进入练习设置", "Practice setup")}
          </button>
        )}
      </footer>
    </dialog>
  );
}
