import { useProductLocale } from "../../i18n/product-locale";
import { minimumBetCbb } from "../../../contracts/solver/game-spec";
import { useNavigate, useLocation } from "react-router-dom";
import type { GameAction, ResearchSource } from "../play/domain";
import { streetNames } from "../play/domain";
import { Board, ComboCards } from "../../shared/ui";

export function PracticeOriginStrip({
  source,
  event,
  back,
  onReference,
  referenceDisabled,
}: {
  source: ResearchSource;
  event: GameAction;
  back: string;
  onReference?: () => void;
  referenceDisabled: boolean;
}) {
  const { root, snapshot, practiceOrigin } = source;
  const en = useProductLocale().locale === "en";
  const navigate = useNavigate();
  const viaRecords = useLocation().state?.viaRecords;
  const action =
    event.kind === "raise"
      ? root?.path.some((a) => a.kind === "raise")
        ? "加注至"
        : "下注至"
      : { check: "过牌", fold: "弃牌", call: "跟注" }[event.kind];
  return (
    <section className="hu-practice-origin" aria-label="HU 练习来源">
      <details>
        <summary>
          <strong>
            第 {snapshot.number} 手 · {streetNames[snapshot.street]} · 第{" "}
            {source.sequence + 1} 步
          </strong>
          <span>
            {" "}
            · {action}
            {event.amount ? " " + event.amount / 100 + " bb" : ""}
          </span>
        </summary>
        <div className="hu-practice-origin-facts">
          <Board cards={snapshot.board} small />
          <span>
            行动方 <ComboCards combo={snapshot.heroCards.join("")} />
            （已知手牌）
          </span>
          <span>行动前底池 {snapshot.pot / 100} bb</span>
          <span>
            本街起点底池 {root ? root.pot / 100 + " bb" : "—"} · 有效后手{" "}
            {root ? root.stack / 100 + " bb" : "—"}
          </span>
        </div>
        <p>
          {practiceOrigin ? (
            <>
              {practiceOrigin.ranges ? (
                practiceOrigin.rangeSource === "conditioned" ? (
                  <>
                    {en
                      ? "Both ranges use their own reach weights at the street start. Study path "
                      : "已带入本街起点双方各自的到达权重。原档路径 "}
                    {practiceOrigin.path?.join(" → ")} ·{" "}
                  </>
                ) : en ? (
                  "The starting ranges retain their original weights. "
                ) : (
                  "已带入开局双席权重。"
                )
              ) : (
                <>
                  {practiceOrigin.rangeIssue === "unavailable" &&
                    (en
                      ? "The original study is unavailable. "
                      : "原研究暂不可读。")}
                  {practiceOrigin.rangeIssue === "mismatch" &&
                    (en
                      ? "The original input could not be verified. "
                      : "原档条件无法核实。")}
                  {en
                    ? "Enter both ranges for this street. The starting ranges cannot stand in for conditioned ranges. "
                    : "请补充本街双方范围。开局权重不能代替前序行动后的条件范围。"}
                </>
              )}
              {en
                ? "This is a new local tree from this street. Check sizes and future streets before solving."
                : "这是从本街起点重建的新树。仅带入观察到的有效尺寸，后续街默认过牌，请在求解前核对。"}
              {event.amount !== undefined &&
                root &&
                event.amount > root.stack &&
                (en
                  ? " The declared amount exceeds the effective stack. The new tree caps it at "
                  : " 原宣告额超过有效后手，新树只覆盖至 ") +
                  root.stack / 100 +
                  " bb。"}
              {practiceOrigin.minBetCbb !== minimumBetCbb &&
                (en ? " Original minimum bet " : " 原档最小下注 ") +
                  practiceOrigin.minBetCbb / 100 +
                  " bb" +
                  (en ? ", new minimum bet " : "，新树最小下注 ") +
                  minimumBetCbb / 100 +
                  " bb。"}
            </>
          ) : (
            "按本街起点求解。首次带入原牌面、筹码和已观察的下注尺度，未观察尺寸不自动补齐，后续街默认只过牌。双方范围需填写，不把已知手牌当作范围。"
          )}
        </p>
      </details>
      <div className="hu-practice-origin-actions">
        {onReference && (
          <button
            type="button"
            disabled={referenceDisabled}
            onClick={onReference}
          >
            填入参考假设（仅空白范围）
          </button>
        )}
        <a
          href={back}
          onClick={(e) => {
            if (viaRecords && !e.metaKey && !e.ctrlKey) {
              e.preventDefault();
              navigate(-1);
            }
          }}
        >
          返回原手牌
        </a>
      </div>
    </section>
  );
}
