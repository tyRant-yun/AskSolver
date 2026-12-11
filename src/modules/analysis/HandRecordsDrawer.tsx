import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { gameCall } from "../play/client";
import type { HandSummary } from "../play/domain";
import { streetNames } from "../play/domain";
import { practiceReplayUrl } from "./practice-origin";
import { StudyDrawer } from "./StudyDrawer";

export function HandRecordsDrawer({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [hands, setHands] = useState<HandSummary[]>([]),
    [position, setPosition] = useState(
      new URLSearchParams(location.search).get("position") ?? "",
    ),
    [street, setStreet] = useState(
      new URLSearchParams(location.search).get("street") ?? "",
    ),
    [markedOnly, setMarked] = useState(
      new URLSearchParams(location.search).get("marked") === "1",
    ),
    [error, setError] = useState("");
  const navigate = useNavigate();
  useEffect(() => {
    if (!open) return;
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
      });
    return () => {
      active = false;
    };
  }, [open, position, street, markedOnly]);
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
      <div className="study-record-filters">
        <label>
          位置
          <select
            value={position}
            onChange={(e) => setPosition(e.target.value)}
          >
            <option value="">全部 HU 位置</option>
            {["BB", "BTN/SB"].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <label>
          街道
          <select value={street} onChange={(e) => setStreet(e.target.value)}>
            <option value="">全部街道</option>
            {streetNames.slice(0, 4).map((v, i) => (
              <option value={i} key={v}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            checked={markedOnly}
            onChange={(e) => setMarked(e.target.checked)}
          />
          只看疑问
        </label>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="study-records" aria-label="手牌列表">
        {hands.map((h) => (
          <button
            key={h.id}
            onClick={() => {
              onClose();
              navigate(practiceReplayUrl(h.id, 0));
            }}
          >
            <strong>
              第 {h.number} 手 · {h.position}
            </strong>
            <span>
              {h.players}人 ·{" "}
              {h.complete
                ? `${h.decisions}次决定 · ${h.marked}个疑问`
                : "未完成"}
            </span>
            <span>
              {h.net === null
                ? "可继续练习"
                : `${(h.net / (h.sng?.bigBlind ?? 100)).toFixed(2)} bb`}
            </span>
          </button>
        ))}
        {!hands.length && <p>没有符合条件的 HU 牌局。</p>}
      </div>
      <details>
        <summary>记录与导出</summary>
        <p>最近1000手中筛选，最多显示100手。原手与历史报告保留。</p>
        <button onClick={() => void exportHands()}>导出手牌记录</button>
        <a href="/play">前往 HU 练习</a>
      </details>
    </StudyDrawer>
  );
}
