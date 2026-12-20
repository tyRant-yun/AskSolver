import { useEffect, useState, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { gameCall } from "../play/client";
import {
  emptyQuery,
  visibleHands,
  replayStart,
  handResult,
  handTime,
  type RecordQuery,
} from "../play/hand-history";
import type { HandSummary, HandView } from "../play/domain";
import { streetNames } from "../play/domain";
import { practiceReplayUrl } from "./practice-origin";
import { StudyDrawer } from "./StudyDrawer";

export function HandRecordsDrawer({
  open,
  onClose,
  onLeaveStudy,
}: {
  open: boolean;
  onClose: () => void;
  onLeaveStudy?: () => void;
}) {
  const route = useLocation();
  const navigate = useNavigate();
  const [query, setQuery] = useState<RecordQuery>(() => {
    const params = new URLSearchParams(route.search);
    return (
      route.state?.recordQuery ?? {
        ...emptyQuery,
        position: params.get("position") ?? "",
        street: params.get("street") ?? "",
        markedOnly: params.get("marked") === "1",
      }
    );
  });
  const { position, street, markedOnly, number, order } = query;
  const [hands, setHands] = useState<HandSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [opening, setOpening] = useState("");
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const ticket = useRef(0);
  const visible = visibleHands(hands, query);
  const filtered =
    position || street || markedOnly || number || order !== "recent";
  useEffect(
    () => () => {
      ticket.current++;
    },
    [open],
  );
  async function openHand(row: HandSummary) {
    const request = ++ticket.current;
    setOpening(row.id);
    setError("");
    try {
      let sequence = 0;
      if (row.complete && (street || markedOnly)) {
        const hand = await gameCall<HandView>("game_get", { handId: row.id });
        if (ticket.current !== request) return;
        sequence = replayStart(hand, query);
      }
      onLeaveStudy?.();
      // The editor may have replaced its URL after saving or loading a template.
      const entry = window.history.state;
      window.history.replaceState(
        { ...entry, usr: { ...entry?.usr, recordQuery: query } },
        "",
      );
      navigate(practiceReplayUrl(row.id, sequence), {
        state: { fromRecords: true },
      });
    } catch (e) {
      if (ticket.current === request) setError(String(e));
    } finally {
      if (ticket.current === request) setOpening("");
    }
  }
  useEffect(() => {
    if (!open) return;
    setLoading(true);
    setError("");
    setHands([]);
    setOpening("");
    let active = true;
    void gameCall<HandSummary[]>("game_list", {
      position: position || undefined,
      street: street === "" ? undefined : Number(street),
      markedOnly,
    })
      .then((v) => {
        if (active) {
          setHands(v.filter((hand) => hand.players === 2 && !hand.sng));
          setError("");
        }
      })
      .catch((e) => {
        if (active) setError(String(e));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, position, street, markedOnly, reload]);
  async function exportHands() {
    try {
      const backup = await gameCall("game_export");
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(backup)], { type: "application/json" }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = "riverline-hands.json";
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(String(e));
    }
  }
  return (
    <StudyDrawer open={open} onClose={onClose} title="HU 手牌记录">
      <fieldset className="rl-record-fields" disabled={!!opening}>
        <label>
          手牌编号
          <input
            type="search"
            placeholder="搜索编号"
            value={number}
            onChange={(e) => setQuery({ ...query, number: e.target.value })}
          />
        </label>
        <label>
          位置
          <select
            value={position}
            onChange={(e) => setQuery({ ...query, position: e.target.value })}
          >
            <option value="">全部位置</option>
            {["BB", "BTN/SB"].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <label>
          我的行动
          <select
            value={street}
            onChange={(e) => setQuery({ ...query, street: e.target.value })}
          >
            <option value="">全部街道</option>
            {streetNames.slice(0, 4).map((v, i) => (
              <option value={i} key={v}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          排序
          <select
            value={order}
            onChange={(e) =>
              setQuery({
                ...query,
                order: e.target.value as RecordQuery["order"],
              })
            }
          >
            <option value="recent">最近优先</option>
            <option value="gain">净赢优先</option>
            <option value="loss">净输优先</option>
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            checked={markedOnly}
            onChange={(e) =>
              setQuery({ ...query, markedOnly: e.target.checked })
            }
          />
          只看疑问
        </label>
        <button disabled={!filtered} onClick={() => setQuery(emptyQuery)}>
          重置筛选
        </button>
      </fieldset>
      <div
        className="rl-record-results"
        aria-label="手牌列表"
        aria-busy={loading}
      >
        {error && (
          <p role="alert">
            {error}{" "}
            <button onClick={() => setReload((n) => n + 1)}>重新读取</button>
          </p>
        )}
        {loading ? (
          <p role="status">正在读取 HU 手牌…</p>
        ) : (
          <>
            <p role="status">
              {visible.length} 手 ·{" "}
              {street
                ? "定位到" +
                  streetNames[Number(street)] +
                  (markedOnly
                    ? "，优先疑问，否则回到本街首次决定"
                    : "的首次决定")
                : markedOnly
                  ? "定位到首个疑问"
                  : "从第一步回放"}
            </p>
            {visible.length > 0 && (
              <div className="rl-record-cols">
                <span>手牌 / 时间</span>
                <span>位置 / 起始筹码</span>
                <span>决定 / 疑问</span>
                <span>净输赢</span>
              </div>
            )}
            {visible.map((h) => (
              <button
                key={h.id}
                disabled={!!opening}
                onClick={() => void openHand(h)}
              >
                <span>
                  <strong>第 {h.number} 手</strong>
                  <time
                    dateTime={h.created}
                    title={new Date(h.created).toLocaleString()}
                  >
                    {handTime(h.created)}
                  </time>
                </span>
                <span>
                  {h.position ?? "HU"}
                  <small>{h.stackBb ? h.stackBb + " bb" : "—"}</small>
                </span>
                <span>
                  {h.decisions} 次决定
                  <small data-marked={!!h.marked}>
                    {h.marked ? "★ " + h.marked + " 个疑问" : "无标记"}
                  </small>
                </span>
                <strong
                  data-net={
                    h.net === null || !h.net
                      ? "flat"
                      : h.net > 0
                        ? "win"
                        : "loss"
                  }
                >
                  {handResult(h)}
                </strong>
                <b>
                  {opening === h.id
                    ? "读取中…"
                    : h.complete
                      ? "回放 ›"
                      : h.stopped
                        ? "查看 ›"
                        : "继续 ›"}
                </b>
              </button>
            ))}
            {!visible.length && !error && (
              <div className="rl-no-records">
                <strong>
                  {filtered ? "没有符合条件的 HU 牌局。" : "还没有 HU 手牌记录"}
                </strong>
                <p>
                  {filtered
                    ? "试试其他编号、位置或街道。"
                    : "完成练习后，可在这里回到任意一次决定。"}
                </p>
                {filtered ? (
                  <button onClick={() => setQuery(emptyQuery)}>清除条件</button>
                ) : (
                  <a href="/play">前往 HU 练习</a>
                )}
              </div>
            )}
          </>
        )}
      </div>
      <details>
        <summary>记录与导出</summary>
        <p>
          从最近 1000 手按位置、街道和疑问筛选，最多取 100
          手。编号搜索与排序仅作用于本次结果。导出包含全部记录。
        </p>
        <button onClick={() => void exportHands()}>导出手牌记录</button>
        <a href="/play">前往 HU 练习</a>
      </details>
    </StudyDrawer>
  );
}
