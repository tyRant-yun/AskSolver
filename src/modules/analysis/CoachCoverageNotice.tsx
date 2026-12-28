import { hasGroupFrequencies, readingGroups } from "../../../contracts/research-coach";
import { useProductLocale } from "../../i18n/product-locale";
import { rangeGap, type CoachCoverage } from "./coach-coverage";

export function CoachCoverageNotice({ coverage }: { coverage: CoachCoverage }) {
  const { locale } = useProductLocale();
  const t = (zh: string, en: string) => (locale === "en" ? en : zh);
  const { state, missing, observed, canContinue } = coverage;
  const rangeOnly = missing.length === 1 && missing[0] === rangeGap &&
    coverage.readings.some(r=>r.data.proof.projection==="incomplete" && hasGroupFrequencies(r));
  const quality = coverage.readings[0]?.data.proof.sourceQuality;
  const groupsMissing = missing.includes("GROUP_EVIDENCE_UNAVAILABLE");
  const groupValuesMissing = missing.includes("GROUP_VALUES_UNAVAILABLE");
  const valuesMissing = missing.some(
    (code) => code.startsWith("VALUE_") || code.startsWith("NUMERIC_"),
  );
  return (
    <div
      className="rl-answer-support"
      role="status"
      data-agent-coverage={state}
      data-copy-prose
    >
      {observed ? (
        <>
          <b>
            {coverage.readings.some((r) =>
              readingGroups(r).some(
                (g) => g.coverage.positive > 0 && g.filter.allOf.length,
              ),
            )
              ? t("组内频率已核实", "Within-group frequencies checked")
              : t("档内行动频率已核实", "Observed action frequencies checked")}
          </b>
          {" · "}
          {t(
            "只按档内可查组合加权。缺失组合权重未知，不能推广到所有合法手牌。",
            "Weighted over observed combos only. Missing weights are unknown, so these rates cannot describe all legal hands.",
          )}
          {coverage.readings.some((r) =>
            readingGroups(r).some((g) => g.coverage.positive === 0),
          ) &&
            t(
              "部分分组没有可查组合，未计入频率对比。",
              " Groups without observed hands are excluded from the comparison.",
            )}
          {quality === "unmet" &&
            t(
              "原策略全局精度未达标。",
              " The original strategy missed its global accuracy target.",
            )}
          {quality === "unknown" &&
            t("原策略精度未知。", " Source accuracy is unknown.")}
          {quality === "not-evaluated" &&
            t(
              "原策略未做全局评估。",
              " Global accuracy has not been evaluated.",
            )}
        </>
      ) : (
        <>
          <b>{rangeOnly
            ? t("部分范围数据缺失", "Range evidence is incomplete")
            : t("本轮未完整回答", "This answer is incomplete")}</b>
          {missing.includes("DEFENSE_HAND_UNAVAILABLE") && (
            <div>{t("未核实这手牌在所问下注后的策略。", "This hand’s strategy facing the requested bet is unverified.")}</div>
          )}
          {missing.includes("DEFENSE_RANGE_UNAVAILABLE") && (
            <div>{t("未核实面对该下注的全范围频率。", "Range frequencies facing that bet are unverified.")}</div>
          )}
          {missing.includes("DISPLAY_UNCONFIRMED") && (
            <div>{t("未确认工作台已展示目标手牌。", "The workbench did not confirm display of the requested hand.")}</div>
          )}
          {groupsMissing && (
            <div>
              {t(
                "缺少所问分组的策略，不能用单手或全范围频率代替。",
                "The requested group strategy is missing. A single hand or the overall range cannot stand in for it.",
              )}
            </div>
          )}
          {missing.includes(rangeGap) && !groupsMissing && (
            <div>
              {rangeOnly ? t("结论限于有读数的组合，缺失权重未知。", "Only observed combos are covered. Missing weights are unknown.") : t(
                "范围数据不全。只能解读有读数的部分，缺失不能按零算。",
                "Range evidence is incomplete. Only available readings can be used. Missing values are unknown.",
              )}
            </div>
          )}
          {groupValuesMissing && (
            <div>
              {t(
                "所问的组内 EV 或权益未核实。单手读数不能代表整组。",
                "Requested group EV or equity is unverified. A single hand cannot represent the group.",
              )}
            </div>
          )}
          {valuesMissing && !groupValuesMissing && (
            <div>
              {missing.includes("VALUE_ACTION_UNAVAILABLE")
                ? t("目标节点的行动 EV 未核实，不能从频率推算。", "Action EV at the requested decision is unverified and cannot be inferred from frequencies.")
                : missing.includes("VALUE_ABSENT_IN_ARCHIVE")
                ? t(
                    "此档未提供所需价值数据。",
                    "The archive does not provide the requested values.",
                  )
                : t(
                    "所需数值未核实，不能从行动频率推算收益或权益。",
                    "Requested values are unverified. Action frequencies alone cannot establish EV or equity.",
                  )}
            </div>
          )}
          {canContinue && (
            <div>
              {t(
                "可继续核实，可能产生新的模型费用。",
                "You can continue checking. A new provider request may incur cost.",
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
