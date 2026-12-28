import { getProductLocale } from "../../i18n/product-locale";
import { reportText } from "../../i18n/agent-report-messages";
import {UsageDetails} from "./AgentUsage";
import { AgentLatency } from "./AgentLatency";
import type { ResearchTrace } from "../../../contracts/research-agent";
import { CardText } from "./AgentCards";

function codeLabel(code?: string) {
  switch (code) {
    case "UNKNOWN_TOOL":
      return reportText("不在本轮工具清单中");
    case "INVALID_INPUT":
      return reportText("工具参数或协议不符合要求");
    case "RESEARCH_BUDGET_EXHAUSTED":
      return reportText("研究预算已到，未执行此请求");
    case "COMBO_NOT_FOUND":
      return reportText("未找到该组合证据");
    case "INFORMATION_RESTRICTED":
      return reportText("当前权限或条件不允许返回结果");
    case "KNOWLEDGE_UNAVAILABLE":
      return reportText("本地知识库不可用");
    case "INCOMPARABLE":
      return reportText("研究条件不可比较");
    default:
      return code ?? "";
  }
}
export function AgentTrace({ trace, children }: { trace: ResearchTrace; children?: import("react").ReactNode }) {
  const labels: Record<string, string> = {
    "tool.unknown": reportText("未识别的工具请求"),
    "view.current": reportText("读取提问时的选择"),
    "view.show": reportText("工作台定位"),
    "node.locate": reportText("核对节点位置"),
    "node.inspect": reportText("读取节点策略"),
    "combo.inspect": reportText("读取手牌组合"),
    "range.report": reportText("读取范围分布"),
    "chance.report": reportText("读取公共牌报告"),
    "combo.contributions": reportText("读取 EV 构成"),
    "node.compare": reportText("对照研究节点"),
    "study.list": reportText("查找研究档案"),
    "theory.lookup": reportText("读取本地教学知识"),
    "theory.search": reportText("检索本地教学知识"),
    "capabilities.get": reportText("检查可用能力"),
    "solve.preview": reportText("求解资源预检"),
    "constraint.preview": reportText("锁定实验预检"),
    "solve.submit": reportText("提交求解作业"),
    "experiment.submit": reportText("提交研究实验"),
    "job.get": reportText("读取作业状态"),
    "job.list": reportText("查找研究作业"),
    "job.cancel": reportText("停止作业请求"),
    "range.preview": reportText("范围预览"),
  };
  const knowledgeLabels: Record<string, string> = {
    mixing: reportText("混合策略与无差异"),
    ev: reportText("预期收益 EV"),
    "pot-odds": reportText("底池赔率"),
    defense: reportText("防守频率"),
    blockers: reportText("阻挡效应"),
    realization: reportText("权益实现"),
    sizing: reportText("下注尺度"),
    reach: reportText("到达范围"),
    "node-lock": reportText("节点锁定"),
    "mixed-support": reportText("混合策略与行动无差异"),
    "global-error": reportText("全局误差与单手误差"),
    "off-tree-sizing": reportText("未建模下注尺度"),
    "controlled-lock": reportText("节点锁定与受控实验"),
  };
  const outcomes = {
    ok: reportText("成功"),
    denied: reportText("未授权"),
    error: reportText("未取得"),
  };

  const budget = trace.budget;
  const successful = trace.events.filter((e) => e.status === "ok");
  const knowledge = successful.flatMap((e) => e.knowledgeRefs ?? []);
  const failed = trace.events.length - successful.length;
  // Count failed attempts without contradicting a later verified recovery.
  const failureLabel = budget?.status === "complete" && !budget.missingEvidence?.length
    ? reportText("次尝试失败")
    : reportText("项未取得");
  const attempted = trace.events.some(
    (e) => e.operation === "theory.lookup" || e.operation === "theory.search",
  );
  return (
    <details className="rl-trace">
      <summary>
        <span>{reportText("证据来源 ·")} {trace.events.length} {reportText("项")}</span>
        {failed > 0 && <span className="rl-trace-alert">{failed} {failureLabel}</span>}
      </summary>
      {children}
      <div>
        <span>
          {reportText("证据来源 ·")} {trace.events.length} {reportText("项")}{" "}
          {budget && (
            <span>
              {" "}
              · {budget.providerRequests}/{budget.limitRequests}{" "}
              {reportText("次模型")}{" "}
            </span>
          )}
          {budget?.status === "partial" && (
            <span className="rl-trace-alert">
              {" "}· {reportText("本机阶段性结果")}
            </span>
          )}
          {failed > 0 && (
            <span className="rl-trace-alert">
              {" "}
              · {failed} {failureLabel}
            </span>
          )}
        </span>
        <span>
          {knowledge.length
            ? reportText("教学知识") +
              " " +
              new Set(knowledge.map((k) => k.id)).size +
              " " +
              reportText("条")
            : attempted
              ? reportText("知识检索无条目")
              : reportText("未调用知识检索")}
        </span>
      </div>
      <p>
        {reportText(
          "仅记录本机操作与证据身份。教学引用不是 Solver 计算结果；回执成功也不代表模型解释正确。",
        )}{" "}
      </p>
      {trace.latency && (
        <AgentLatency latency={trace.latency} turn={trace.turn} />
      )}
      {budget && (
        <div className="rl-trace-budget">
          <b>
            {budget.status === "partial"
              ? reportText("本机阶段性结果")
              : reportText("研究结束")}{" "}
            ·{" "}
            {
              {
                legacy: reportText("兼容"),
                auto: reportText("自动"),
                quick: reportText("快速"),
                standard: reportText("标准"),
                deep: reportText("深入"),
              }[budget.profile]
            }
            {budget.profile === "auto"
              ? ` → ${{ legacy: reportText("兼容"), quick: reportText("快速"), standard: reportText("标准"), deep: reportText("深入") }[budget.effective]}`
              : ""}
          </b>
          <span>
            {reportText("推理")} {budget.configuredEffort}
            {budget.effectiveEffort !== budget.configuredEffort
              ? ` → ${budget.effectiveEffort}`
              : ""}{" "}
            · {(budget.elapsedMs / 1000).toFixed(1)}s
            {budget.synthesis ? " " + reportText("· 已进入最终综合轮") : ""}
          </span>
          <span>
            {reportText("模型")} {budget.providerRequests}/
            {budget.limitRequests} {reportText("· 工具")} {budget.semanticCalls}
            /{budget.limitSemanticCalls} {reportText("· 本机读取")}{" "}
            {budget.localReads}/{budget.limitLocalReads}
            {budget.toolRounds!==undefined&&budget.limitToolRounds!==undefined
              ? ` · ${reportText("工具轮数")} ${budget.toolRounds}/${budget.limitToolRounds}` : ""}
            {budget.reusedReads
              ? getProductLocale() === "en"
                ? ` · ${budget.reusedReads} reused`
                : ` · 复用 ${budget.reusedReads}`
              : ""}
            {budget.rejectedToolAttempts
              ? getProductLocale() === "en"
                ? ` · ${budget.rejectedToolAttempts} tool attempts rejected`
                : ` · 未进入工具预算 ${budget.rejectedToolAttempts} 次`
              : ""}
          </span>
          <span>
            {reportText("输入")}{" "}
            {budget.inputTokens?.toLocaleString() ?? reportText("未知")}{" "}
            {reportText("· 生成")}{" "}
            {budget.completionTokens?.toLocaleString() ?? reportText("未知")}{" "}
            token
            {budget.reasoningTokens !== null
              ? getProductLocale() === "en"
                ? ` (${budget.reasoningTokens.toLocaleString()} reasoning)`
                : `（思考 ${budget.reasoningTokens.toLocaleString()}）`
              : ""}
          </span>
          <UsageDetails budget={budget}/>
          <span>
            {reportText("生成额度占用上界")}{" "}
            {budget.chargedCompletionUpperBound.toLocaleString()}/
            {budget.limitCompletionTokens.toLocaleString()} token
          </span>
          {budget.limitOutputTokens!==undefined&&<span>
            {reportText("单次生成上限")} {budget.limitOutputTokens.toLocaleString()} token
            {budget.finalOutputTokens!==undefined?` · ${reportText("最终轮额度")} ${budget.finalOutputTokens.toLocaleString()}`:""}
          </span>}
          {budget.providerFinishes?.length ? <span>
            {reportText("模型返回状态")} {budget.providerFinishes.map(stop=>({
              stop:reportText("正常结束"),completed:reportText("正常结束"),tool_calls:reportText("请求工具"),
              length:reportText("生成截断"),incomplete:reportText("答复不完整"),empty:reportText("无可见正文"),
              "rate-limit":getProductLocale()==="en"?"Rate limit (429)":"服务限流（429）",
              auth:getProductLocale()==="en"?"Access rejected":"服务拒绝授权",
              server:getProductLocale()==="en"?"Server error":"模型服务不可用",
              protocol:reportText("协议异常"),network:reportText("网络或超时"),cancelled:reportText("已取消"),other:reportText("其他状态"),
            })[stop]).join(" → ")}
          </span>:null}
          {budget.providerStops?.some((s) => !["stop", "completed", "tool_calls"].includes(s)) && (
            <span>
              {getProductLocale() === "en" ? "Provider stop codes" : "模型停止码"}{" "}
              {budget.providerStops.join(" → ")}
            </span>
          )}
          {!!budget.missingEvidence?.length && (
            <span style={{ overflowWrap: "anywhere" }}>
              {getProductLocale() === "en" ? "Missing evidence" : "缺失证据"}{" "}
              {budget.missingEvidence.join(" · ")}
            </span>
          )}
          <span>
            {reportText("结束原因：")}{" "}
            {
              {
                answer: reportText("已回答"),
                "request-limit": reportText("模型往返上限"),
                "semantic-limit": reportText("工具调用上限"),
                "tool-round-limit": reportText("工具轮数上限"),
                "input-limit": reportText("输入上下文上限"),
                "public-text-limit": reportText("文字显示上限"),
                "local-limit": reportText("本机读取上限"),
                "time-limit": reportText("超时"),
                "completion-limit": reportText("生成额度上限"),
                "no-progress": reportText("重复读取无新证据"),
                "provider-incomplete": reportText("模型答复不完整"),
                "provider-error": reportText("模型服务异常"),
              }[budget.stop]
            }
            {budget.omittedReceipts
              ? getProductLocale() === "en"
                ? ` · ${budget.omittedReceipts} receipts omitted`
                : ` · ${budget.omittedReceipts} 项回执未记录`
              : ""}
          </span>
        </div>
      )}
      <ol aria-label={reportText("证据来源链")}>
        {trace.events.map((event) => (
          <li key={event.seq}>
            <div className="rl-trace-heading">
              <b>
                {event.seq}.{" "}
                {Object.hasOwn(labels, event.operation)
                  ? labels[event.operation]
                  : reportText("研究操作")}
              </b>
              <span data-status={event.status}>
                {outcomes[event.status]} · {event.durationMs} ms
              </span>
            </div>
            {event.code && (
              <div title={event.code}>{codeLabel(event.code)}</div>
            )}
            {event.references.map((ref, index) => (
              <div
                key={index}
                className="rl-trace-reference"
                title={ref.studyId + " · " + JSON.stringify(ref.path)}
              >
                <span>
                  {reportText("档案")} {ref.studyId.slice(0, 8)} ·{" "}
                  {ref.path.length
                    ? reportText("行动线") + " " + ref.path.join(" → ")
                    : reportText("根节点")}
                </span>
                {ref.seat !== undefined && (
                  <span>
                    {ref.seat === 0 ? "OOP" : "IP"}{" "}
                    {ref.combo && <CardText text={ref.combo} />}
                  </span>
                )}
              </div>
            ))}
            {event.knowledgeRefs?.length ? (
              <ul className="rl-trace-knowledge">
                {event.knowledgeRefs.map((ref, i) => (
                  <li key={i}>
                    <strong title={ref.id}>
                      {Object.hasOwn(knowledgeLabels, ref.id)
                        ? knowledgeLabels[ref.id]
                        : ref.id}
                    </strong>
                    <small>
                      {reportText("目录")} {ref.catalogVersion}{" "}
                      {reportText("· 来源")} {ref.sourceVersion}
                    </small>
                  </li>
                ))}
              </ul>
            ) : null}
            {event.receiptSha256 && (
              <div className="rl-trace-digest" title={event.receiptSha256}>
                {reportText("回执 SHA-256")} {event.receiptSha256.slice(0, 12)}…
              </div>
            )}
          </li>
        ))}
      </ol>
    </details>
  );
}
