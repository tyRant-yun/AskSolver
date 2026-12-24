import { AgentLatency } from "./AgentLatency";
import type { ResearchTrace } from "../../../contracts/research-agent";
import { CardText } from "./AgentCards";

const labels: Record<string, string> = {
  "tool.unknown": "未识别的工具请求",
  "view.current": "读取提问时的选择",
  "view.show": "工作台定位",
  "node.locate": "核对节点位置",
  "node.inspect": "读取节点策略",
  "combo.inspect": "读取手牌组合",
  "range.report": "读取范围分布",
  "chance.report": "读取公共牌报告",
  "combo.contributions": "读取 EV 构成",
  "node.compare": "对照研究节点",
  "study.list": "查找研究档案",
  "theory.lookup": "读取本地教学知识",
  "theory.search": "检索本地教学知识",
  "capabilities.get": "检查可用能力",
  "solve.preview": "求解资源预检",
  "constraint.preview": "锁定实验预检",
  "solve.submit": "提交求解作业",
  "experiment.submit": "提交研究实验",
  "job.get": "读取作业状态",
  "job.list": "查找研究作业",
  "job.cancel": "停止作业请求",
  "range.preview": "范围预览",
};
const knowledgeLabels: Record<string, string> = {
  mixing: "混合策略与无差异",
  ev: "预期收益 EV",
  "pot-odds": "底池赔率",
  defense: "防守频率",
  blockers: "阻挡效应",
  realization: "权益实现",
  sizing: "下注尺度",
  reach: "到达范围",
  "node-lock": "节点锁定",
  "mixed-support": "混合策略与行动无差异",
  "global-error": "全局误差与单手误差",
  "off-tree-sizing": "未建模下注尺度",
  "controlled-lock": "节点锁定与受控实验",
};
const outcomes = { ok: "成功", denied: "未授权", error: "未取得" };
function codeLabel(code?: string) {
  switch (code) {
    case "UNKNOWN_TOOL":
      return "不在本轮工具清单中";
    case "INVALID_INPUT":
      return "工具参数或协议不符合要求";
    case "RESEARCH_BUDGET_EXHAUSTED":
      return "研究预算已到，未执行此请求";
    case "COMBO_NOT_FOUND":
      return "未找到该组合证据";
    case "INFORMATION_RESTRICTED":
      return "当前权限或条件不允许返回结果";
    case "KNOWLEDGE_UNAVAILABLE":
      return "本地知识库不可用";
    case "INCOMPARABLE":
      return "研究条件不可比较";
    default:
      return code ?? "";
  }
}
export function AgentTrace({ trace }: { trace: ResearchTrace }) {
  const budget = trace.budget;
  const successful = trace.events.filter((e) => e.status === "ok");
  const knowledge = successful.flatMap((e) => e.knowledgeRefs ?? []);
  const failed = trace.events.length - successful.length;
  const attempted = trace.events.some(
    (e) => e.operation === "theory.lookup" || e.operation === "theory.search",
  );
  return (
    <details className="rl-trace">
      <summary>
        <span>
          证据来源 · {trace.events.length} 项
          {budget && (
            <span>
              {" "}
              · {budget.providerRequests}/{budget.limitRequests} 次模型
            </span>
          )}
          {failed > 0 && (
            <span className="rl-trace-alert"> · {failed} 项未取得</span>
          )}
        </span>
        <span>
          {knowledge.length
            ? "教学知识 " + new Set(knowledge.map((k) => k.id)).size + " 条"
            : attempted
              ? "知识检索无条目"
              : "未调用知识检索"}
        </span>
      </summary>
      <p>
        仅记录本机操作与证据身份。教学引用不是 Solver
        计算结果；回执成功也不代表模型解释正确。
      </p>
      {trace.latency && (
        <AgentLatency latency={trace.latency} turn={trace.turn} />
      )}
      {budget && (
        <div className="rl-trace-budget">
          <b>
            {budget.status === "partial" ? "本机阶段性结果" : "研究结束"} ·{" "}
            {
              {
                legacy: "兼容",
                auto: "自动",
                quick: "快速",
                standard: "标准",
                deep: "深入",
              }[budget.profile]
            }
            {budget.profile === "auto"
              ? ` → ${{ legacy: "兼容", quick: "快速", standard: "标准", deep: "深入" }[budget.effective]}`
              : ""}
          </b>
          <span>
            推理 {budget.configuredEffort}
            {budget.effectiveEffort !== budget.configuredEffort
              ? ` → ${budget.effectiveEffort}`
              : ""}{" "}
            · {(budget.elapsedMs / 1000).toFixed(1)}s
            {budget.synthesis ? " · 已进入最终综合轮" : ""}
          </span>
          <span>
            模型 {budget.providerRequests}/{budget.limitRequests} · 工具{" "}
            {budget.semanticCalls}/{budget.limitSemanticCalls} · 本机读取{" "}
            {budget.localReads}/{budget.limitLocalReads}
            {budget.reusedReads ? ` · 复用 ${budget.reusedReads}` : ""}
            {budget.rejectedToolAttempts
              ? ` · 未进入工具预算 ${budget.rejectedToolAttempts} 次`
              : ""}
          </span>
          <span>
            输入 {budget.inputTokens?.toLocaleString() ?? "未知"} · 生成{" "}
            {budget.completionTokens?.toLocaleString() ?? "未知"} token
            {budget.reasoningTokens !== null
              ? `（思考 ${budget.reasoningTokens.toLocaleString()}）`
              : ""}
          </span>
          <span>
            生成额度占用上界{" "}
            {budget.chargedCompletionUpperBound.toLocaleString()}/
            {budget.limitCompletionTokens.toLocaleString()} token
          </span>
          <span>
            结束原因：
            {
              {
                answer: "已回答",
                "request-limit": "模型往返上限",
                "semantic-limit": "工具调用上限",
                "local-limit": "本机读取上限",
                "time-limit": "超时",
                "completion-limit": "生成额度上限",
                "no-progress": "重复读取无新证据",
                "provider-incomplete": "模型答复不完整",
                "provider-error": "模型服务异常",
              }[budget.stop]
            }
            {budget.omittedReceipts
              ? ` · ${budget.omittedReceipts} 项回执未记录`
              : ""}
          </span>
        </div>
      )}
      <ol aria-label="证据来源链">
        {trace.events.map((event) => (
          <li key={event.seq}>
            <div className="rl-trace-heading">
              <b>
                {event.seq}.{" "}
                {Object.hasOwn(labels, event.operation)
                  ? labels[event.operation]
                  : "研究操作"}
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
                  档案 {ref.studyId.slice(0, 8)} ·{" "}
                  {ref.path.length
                    ? "行动线 " + ref.path.join(" → ")
                    : "根节点"}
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
                      目录 {ref.catalogVersion} · 来源 {ref.sourceVersion}
                    </small>
                  </li>
                ))}
              </ul>
            ) : null}
            {event.receiptSha256 && (
              <div className="rl-trace-digest" title={event.receiptSha256}>
                回执 SHA-256 {event.receiptSha256.slice(0, 12)}…
              </div>
            )}
          </li>
        ))}
      </ol>
    </details>
  );
}
