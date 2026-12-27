import { methodLabel, opponentLabel, tuningSummary } from "./PracticeOpponent";
import { PreflopFacts } from "./PracticeLineFields";
import { Board } from "../../shared/ui";
import { practiceStreet } from "../../i18n/practice-messages";
import {
  actionLabel,
  type PracticeAction,
  type PracticeReview,
} from "./practice-evidence";
import type { PracticeGrade } from "./practice-progress";
import { scenarioLabel, deviationText } from "./practice-experiment-text";
import { practiceResult, type PracticeSnapshot } from "./practice-snapshot";
import s from "./PracticeReview.module.css";

export const money = (cbb: number) => (cbb / 100).toFixed(2) + " bb";
export function value(n: number) {
  if (n !== 0 && Math.abs(n) < 0.00001) return n.toExponential(2);
  return String(+n.toFixed(5));
}
const percent = (p: number) =>
  p < 1 && p > 0.9999999 ? ">99.99999%" : value(p * 100) + "%";
export const seatLabel = (i: number) => (i === 0 ? "OOP" : "IP");

export function actionText(label: string, en: boolean) {
  if (label === "check") return en ? "Check" : "过牌";
  if (label === "call") return en ? "Call" : "跟注";
  if (label === "fold") return en ? "Fold" : "弃牌";
  const [kind, price] = label.split(":");
  return (
    (kind === "bet-to"
      ? en
        ? "Bet "
        : "下注至 "
      : en
        ? "Raise to "
        : "加注至 ") + money(Number(price))
  );
}
export function actualText(a: PracticeAction, en: boolean) {
  return (
    actionText(actionLabel(a), en) +
    (a.kind === "call" ? " " + money(a.addedCbb) : "")
  );
}
export type Row = { review: PracticeReview; status?: PracticeGrade["status"] };
export function verdictText(r: PracticeReview, en: boolean) {
  switch (r.verdict) {
    case "best":
      return en ? "Best EV" : "最高 EV";
    case "close":
      return en ? "Within tolerance" : "微小差距";
    case "in-mix":
      return en ? "Mixed strategy" : "混合策略";
    case "loss":
      return (en ? "Loss " : "损失 ") + value(r.lossBb!) + " bb";
    default:
      return en ? "Unrated" : "未评分";
  }
}
function comment(r: PracticeReview, en: boolean) {
  if (r.deviation) return deviationText(r.deviation.kind, en);
  if (r.valueIssue) {
    const issue: Record<
      NonNullable<PracticeReview["valueIssue"]>,
      [string, string]
    > = {
      deferred: [
        "频率已核对，行动 EV 待计算。",
        "Frequencies verified. EV pending.",
      ],
      "resource-limit": [
        "本步估值超出可用资源，已保留原档策略。",
        "EV exceeds the available budget. The saved strategy is shown.",
      ],
      timeout: [
        "本步估值超时，已保留原档策略。",
        "EV timed out. The saved strategy is shown.",
      ],
      busy: ["估值器正忙，可稍后重试。", "The evaluator is busy. Retry later."],
      cancelled: ["本步估值已取消。", "EV calculation cancelled."],
      unavailable: [
        "此环境暂时不能计算行动 EV。",
        "The evaluator is unavailable on this host.",
      ],
      verification: [
        "无法核实本步 EV，仅展示已核对的频率。",
        "EV could not be verified. Only verified frequencies are shown.",
      ],
    };
    return issue[r.valueIssue][en ? 1 : 0];
  }
  const proof = r.terminalProof;
  if (r.verdict === "loss" && proof) {
    const loss = proof.outcome === "lose";
    return en
      ? "Against all " +
          proof.compatible +
          " compatible starting hands, a call " +
          (loss
            ? "loses. Folding saves the call."
            : "wins. Folding gives up the pot.")
      : "扣除阻断后，对手起始范围剩下的 " +
          proof.compatible +
          " 个组合全都" +
          (loss
            ? "击败你。弃牌可省下跟注额。"
            : "输给你。跟注可赢得可争夺底池。");
  }
  switch (r.verdict) {
    case "in-mix":
      return en
        ? "This combo uses this action with positive weight. The model gap alone does not prove a mistake."
        : "这个组合以正频率选择了该动作。仅凭模型差值不能判错。";
    case "close":
      return en
        ? "The difference is too small to call a mistake."
        : "差值在容差内，不计失误。";
    case "best":
      return en
        ? "This action has the highest model EV here."
        : "在这个节点，该动作达到最高模型 EV。";
    case "loss": {
      const best = r.actions.reduce((left, a) =>
        a.evBb! > left.evBb! ? a : left,
      );
      return (
        (en
          ? "The study gives this action zero weight. Compare with "
          : "原档给这个动作的权重为零。可对照 ") +
        actionText(best.label, en) +
        (en ? " at " : " 的 ") +
        percent(best.frequency) +
        (en ? " frequency." : " 频率。")
      );
    }
  }
  const message: Record<PracticeReview["reason"], [string, string]> = {
    approximate: [
      "近似对手 · 无同档 EV，不计入练习成绩。",
      "Approximate opponent. No matching study EV or score.",
    ],
    "off-tree": [
      "实际行动超出原树。保留真实金额，不套用相近尺度。",
      "The actual action is outside the tree. No substitute size was used.",
    ],
    unavailable: [
      "原档或读取服务不可用。请恢复原档后重试。",
      "Study unavailable. Restore the original and retry.",
    ],
    unreachable: [
      "原策略无法正权重到达此节点或组合。",
      "No positive reach for this node or hand.",
    ],
    mismatch: [
      "原档、行动或价格不一致，无法核实。",
      "Study, actions or prices do not match.",
    ],
    "no-values": [
      "已核对策略，但本步缺少可验证的行动 EV。",
      "Strategy verified. Action EVs are unavailable.",
    ],
    "quality-unknown": [
      "原档缺少收敛证明，仅展示模型差值。",
      "Convergence unknown. The gap is for reference.",
    ],
    unconverged: ["原解未达目标，仅作参考。", "The study missed its target."],
    "target-too-loose": [
      "原档误差超过练习评分上限。",
      "Study error exceeds the grading limit.",
    ],
    "low-reach": [
      "节点到达、组合权重或组合占比过低，证据不足。",
      "The line or hand is too rare to grade.",
    ],
    experiment: [
      "固定偏差对手。以下对照只解释所选实验，不计成绩。",
      "Fixed opponent experiment. Comparisons apply to this scenario only. No grade.",
    ],
    guided: [
      "同手重练有提示，不计成绩。",
      "Guided replay is excluded from progress.",
    ],
    residual: [
      "该组合的混合动作与 EV 差异较大，暂不评分。",
      "The local mix and EVs disagree. No grade assigned.",
    ],
    resolved: ["已核对。", "Verified."],
  };
  return message[r.reason][en ? 1 : 0];
}
export function PracticeDecision({
  snapshot,
  decision,
  row,
  en,
}: {
  snapshot: PracticeSnapshot;
  decision: number;
  row?: Row;
  en: boolean;
}) {
  const a = snapshot.actions[decision],
    r = row?.review,
    deviation = r?.deviation;
  const board = snapshot.board.slice(0, a.street + 2);
  const result = practiceResult(snapshot);

  const seat = seatLabel(a.actor);
  const selected = a.actor === snapshot.hero;
  const record = snapshot.bot.find((d) => d.sequence === decision);
  const method = record?.method,
    search = record?.search;
  const path =
    search?.status === "used"
      ? en
        ? search.rounds + " rounds · Effective all-in " + money(search.priceCbb)
        : search.rounds + " 轮 · 有效全下 " + money(search.priceCbb)
      : search?.status === "menu"
        ? [
            "v5 · " + search.rounds + (en ? " rounds" : " 轮"),
            (en ? "Effective " : "有效上限 ") + money(search.effectiveCbb),
            search.targetsCbb.length
              ? (en ? "Targets " : "本步可加到 ") +
                search.targetsCbb.map(money).join(" / ")
              : en
                ? "Fold or call"
                : "仅弃牌或跟注",
            ...(search.added.length
              ? [
                  (en
                    ? "Recalculated with actual river prices "
                    : "按河牌实价重算 ") +
                    search.added
                      .map(
                        ({ step, toCbb, effectiveCbb }) =>
                          "#" +
                          (step + 1) +
                          " " +
                          money(toCbb) +
                          (effectiveCbb < toCbb
                            ? (en ? " (effective " : "（有效 ") +
                              money(effectiveCbb) +
                              (en ? ")" : "）")
                            : ""),
                      )
                      .join(" · "),
                ]
              : []),
          ].join(" · ")
        : search?.status === "raises"
          ? (en
              ? search.rounds + " rounds · Bet and raise to "
              : search.rounds + " 轮 · 下注及加到 ") +
            search.targetsCbb.map((c) => money(c)).join(" → ")
          : search?.status === "v2"
            ? "v2 · " +
              {
                price: en ? "Different bet size" : "实际下注金额不同",
                deeper: en ? "Raise possible" : "仍可加注",
                menu: en ? "Other action tree" : "行动树不同",
                stacks: en ? "Unequal starting stacks" : "本街起始筹码不同",
                depth:
                  record?.executed === "hu-practice/balanced/5"
                    ? en
                      ? "River line exceeds the search limit"
                      : "河牌行动超出搜索上限"
                    : en
                      ? "More than four raises"
                      : "超过四次加注",
              }[search.reason]
            : record?.executed.startsWith("hu-practice/balanced/") && method
              ? "v2"
              : undefined;
  const data = [
    [en ? "Pot in play" : "可争夺底池", money(a.contestablePotCbb)],
    [en ? "To call" : "有效待跟", money(a.callCbb)],
    [en ? "Added" : "本次投入", money(a.addedCbb)],
    [en ? "Street total" : "本街已投", money(a.toCbb)],
  ];
  return (
    <>
      <div className={s.spot}>
        <div>
          <small>
            {practiceStreet(a.street)} · {seat} ·{" "}
            {selected ? (en ? "You" : "你") : en ? "Opponent" : "对手"}
          </small>
          <h3>
            {snapshot.combos[a.actor]}　{actualText(a, en)}
          </h3>
        </div>
        <Board cards={board} small />
      </div>
      {method && method !== "archive" && (
        <p className={s.note}>
          {methodLabel(method, en)} · {path && path + " · "}
          {en ? "Training opponent, no EV grade" : "练习对手，不作 EV 评分"}
        </p>
      )}
      <dl className={s.prices}>
        {data.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      {a.uncallableCbb > 0 && (
        <p>
          {en ? "Beyond effective stacks" : "超出有效后手"}　
          {money(a.uncallableCbb)}
        </p>
      )}
      {!r ? (
        <p role="status">
          {en ? "Waiting for this decision…" : "等待核对这一步…"}
        </p>
      ) : (
        <>
          <div className={s.result} data-loss={r.verdict === "loss"}>
            <div>
              <strong>{verdictText(r, en)}</strong>
              {r.gapBb !== null && r.verdict !== "loss" && (
                <span>
                  {en ? "Model gap " : "模型差值 "}
                  {value(r.gapBb)} bb
                </span>
              )}
              {r.coverage === "exact" && (
                <small>
                  {r.experiment
                    ? scenarioLabel(r.experiment, en)
                    : en
                      ? "Exact node"
                      : "同树精确匹配"}
                </small>
              )}
            </div>
            <p>{comment(r, en)}</p>
          </div>
          {r.actions.length > 0 && (
            <>
              <div className={s.tableScroll}>
                <table className={s.ev}>
                  <caption>
                    {deviation?.kind === "response"
                      ? en
                        ? "Best response · net EV (bb)"
                        : "最佳回应对照 · 净 EV (bb)"
                      : deviation?.kind === "frequency"
                        ? en
                          ? "Opponent probabilities"
                          : "对手频率对照"
                        : en
                          ? "Study actions for this combo"
                          : "原档单组合行动"}
                  </caption>
                  <thead>
                    <tr>
                      <th>{en ? "Action" : "动作"}</th>
                      <th>
                        {r.experiment
                          ? en
                            ? "Study mix"
                            : "原档频率"
                          : en
                            ? "Frequency"
                            : "频率"}
                      </th>
                      {deviation?.kind === "response" ? (
                        <>
                          <th>{en ? "Original" : "原对手"}</th>
                          <th>{en ? "Changed" : "偏差对手"}</th>
                        </>
                      ) : deviation?.kind === "frequency" ? (
                        <th>{en ? "Experiment" : "实验频率"}</th>
                      ) : (
                        !r.experiment && (
                          <>
                            <th>EV (bb)</th>
                            <th>{en ? "Gap (bb)" : "差值 (bb)"}</th>
                          </>
                        )
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {r.actions.map((a, i) => {
                      const best = r.actions.every((v) => v.evBb !== null)
                        ? Math.max(...r.actions.map((v) => v.evBb!))
                        : null;
                      return (
                        <tr key={a.label} data-chosen={r.selectedIndex === i}>
                          <td>
                            {actionText(a.label, en)}
                            {r.selectedIndex === i && (
                              <b>{en ? " · Played" : " · 实际"}</b>
                            )}
                          </td>
                          <td>{percent(a.frequency)}</td>
                          {deviation?.kind === "response" ? (
                            <>
                              <td>{value(deviation.beforeBb[i])}</td>
                              <td>{value(deviation.afterBb[i])}</td>
                            </>
                          ) : deviation?.kind === "frequency" ? (
                            <td>{percent(deviation.frequencies[i])}</td>
                          ) : (
                            !r.experiment && (
                              <>
                                <td>{a.evBb === null ? "—" : value(a.evBb)}</td>
                                <td>
                                  {best === null || a.evBb === null
                                    ? "—"
                                    : value(best - a.evBb)}
                                </td>
                              </>
                            )
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className={s.note}>
                {r.experiment && (en ? "Original study · " : "原档 · ")}
                {r.nodeReach !== undefined && (
                  <>
                    {en ? "Node reach " : "节点到达 "}
                    {percent(r.nodeReach)} ·{" "}
                  </>
                )}
                {en ? "Reach weight " : "到达权重 "}
                {r.reach === null ? "—" : value(r.reach)} ·{" "}
                {en ? "Combo share " : "组合占比 "}
                {r.share === null ? "—" : percent(r.share)}
                {r.quality.state !== "unknown" && (
                  <>
                    {" "}
                    ·{" "}
                    {r.quality.basis === "physical"
                      ? en
                        ? "Physical error "
                        : "物理复核误差 "
                      : en
                        ? "Training error "
                        : "训练误差 "}
                    {value(r.quality.actualPct)}% / {en ? "target " : "目标 "}
                    {value(r.quality.targetPct)}%
                  </>
                )}
              </p>
            </>
          )}
          {row?.status && (
            <p className={s.note}>
              {
                {
                  counted: en
                    ? "Saved in local progress."
                    : "已计入本机练习进度。",
                  duplicate: en
                    ? "Already counted."
                    : "相同练习已记录，未重复计入。",
                  excluded: en
                    ? "Imported or earlier hand. Excluded from progress."
                    : "导入或重置前的牌局，不计入本机进度。",
                  unrated: en ? "Excluded from progress." : "未计入本机进度。",
                }[row.status]
              }
            </p>
          )}
        </>
      )}
      <details className={s.facts}>
        <summary>
          {en ? "Hand, settlement and source" : "牌局结算与来源"}
        </summary>
        <p>
          {en ? "Final board" : "终局公共牌"}　{snapshot.board.join(" ")}
        </p>
        {snapshot.root.randomFlop && <p>{en ? "Random flop" : "随机翻牌"}</p>}
        {snapshot.root.rangeSnapshot && (
          <PreflopFacts snapshot={snapshot.root.rangeSnapshot} en={en} />
        )}
        <p>
          {en ? "Pot awarded " : "已分配底池 "}
          {money(result.awardedCbb)} ·{" "}
          {result.deadCbb === null
            ? en
              ? "Opening pot split between seats for accounting"
              : "起始底池按两席均摊，奇数多计给 IP"
            : (en ? "From folded seats " : "弃牌席投入 ") +
              money(result.deadCbb)}
        </p>
        {snapshot.combos.map((c, i) => (
          <p key={i}>
            {seatLabel(i)} · {c}　{en ? "Start " : "开局 "}
            {money(snapshot.root.stacksCbb[i])} · {en ? "Returned " : "退款 "}
            {money(snapshot.returnedCbb[i])} · {en ? "Final " : "结算后 "}
            {money(snapshot.finalStacksCbb[i])} · {en ? "Net " : "净额 "}
            {money(result.netCbb[i])}
          </p>
        ))}
        <p>
          {en ? "Root pot " : "起始底池 "}
          {money(snapshot.root.potCbb)} · {en ? "Minimum bet " : "最小下注 "}
          {money(snapshot.root.minBetCbb)} ·{" "}
          {snapshot.experiment
            ? en
              ? "Fixed opponent experiment"
              : "固定偏差对手"
            : opponentLabel(snapshot.opponent, en)}
          {snapshot.tuning && " · " + tuningSummary(snapshot.tuning, en)}
          {snapshot.switchedAt !== undefined &&
            " → " +
              (en ? "approximate from step " : "近似对手，从第 ") +
              (snapshot.switchedAt + 1) +
              (en ? "" : " 步起")}
        </p>
        <p>
          {en ? "Input " : "局面 "}
          <code>{snapshot.rootHash}</code>
        </p>
        {snapshot.experiment && (
          <>
            <p>
              {scenarioLabel(snapshot.experiment, en)} ·{" "}
              {seatLabel(snapshot.experiment.actor)} ·{" "}
              {snapshot.experiment.sites}
              {en ? " nodes" : " 个节点"} · {snapshot.experiment.rows}
              {en ? " hand rows" : " 行组合"}
              <br />
              <code>{snapshot.experiment.jobId}</code>
            </p>
            <p>
              {en ? "Receipt " : "实验回执 "}
              <code>{snapshot.experiment.evidenceSha256}</code>
              {"modelSha256" in snapshot.experiment && (
                <>
                  <br />
                  {en ? "Model " : "对手模型 "}
                  <code>{snapshot.experiment.modelSha256}</code>
                </>
              )}
            </p>
          </>
        )}
        {snapshot.root.study && (
          <>
            <p>
              {en ? "Study " : "研究 "}
              <code>{snapshot.root.study.studyId}</code>
            </p>
            <p>
              {en ? "Strategy " : "策略 "}
              <code>{snapshot.root.study.policySha256}</code>
            </p>
            {r?.path && (
              <p>
                {en ? "Path " : "路径 "}
                {JSON.stringify(r.path)}
              </p>
            )}
            {r?.evaluatorSha256 && (
              <p>
                {en ? "Evaluator " : "评估器 "}
                <code>{r.evaluatorSha256}</code>
              </p>
            )}
          </>
        )}
      </details>
    </>
  );
}
