import { aiUi } from "../../i18n/ai-messages";
import type { ResearchLatency } from "../../../contracts/research-latency";
const phaseLabels = () => ({
  profile: aiUi("模型配置"),
  context: aiUi("本机上下文"),
  knowledge: aiUi("知识预取"),
  comparisonPrefetch: aiUi("对照研究预取检查"),
  payload: aiUi("请求序列化"),
  local: aiUi("本机读取与验证"),
  tool: aiUi("工具处理"),
  displayAck: aiUi("显示确认"),
  finalize: aiUi("证据与结论整理"),
});
const duration = (ms: number | undefined) =>
  ms === undefined
    ? aiUi("未观察")
    : ms < 1000
      ? `${ms} ms`
      : `${(ms / 1000).toFixed(2)} s`;
export function AgentLatency({
  latency,
  turn,
}: {
  latency: ResearchLatency;
  turn?: string;
}) {
  const { requests, phases, client } = latency;
  const label = phaseLabels();
  const providerMs = requests.reduce((n, r) => n + r.endMs - r.startMs, 0);
  function exportReceipt() {
    const url = URL.createObjectURL(
      new Blob(
        [JSON.stringify({ ...(turn ? { turn } : {}), latency }, null, 2)],
        { type: "application/json" },
      ),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "asksolver-latency.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
  return (
    <details data-agent-latency className="rl-trace-budget">
      <summary>
        {aiUi("运行耗时 · 服务端")} {duration(latency.elapsedMs)}{" "}
        {aiUi("· 模型")} {duration(providerMs)}
      </summary>
      <p>
        {aiUi("各阶段可能嵌套，不能累加。服务端与浏览器使用各自的相对时钟。")}
      </p>
      <button type="button" onClick={exportReceipt}>
        {aiUi("导出耗时 JSON")}
      </button>
      {client && (
        <p
          data-agent-client-latency
          data-first-draft-committed-ms={client.firstDraftCommittedMs}
          data-first-draft-received-ms={client.firstDraftReceivedMs}
          data-final-committed-ms={client.finalCommittedMs}
          data-done-received-ms={client.doneReceivedMs}
        >
          {aiUi("首次草稿 DOM 提交")} {duration(client.firstDraftCommittedMs)}{" "}
          {aiUi("· 最终 DOM 提交")} {duration(client.finalCommittedMs)}{" "}
          {aiUi("· 结果序列化")} {duration(client.serverSerializationMs)}
        </p>
      )}
      {requests.map((r) => (
        <p key={r.id} data-agent-provider-latency={r.id}>
          {r.phase === "synthesis" ? aiUi("综合") : aiUi("模型")} #{r.id} ·{" "}
          {r.status} · {duration(r.endMs - r.startMs)} {aiUi("· 响应头")}{" "}
          {duration(
            r.headersMs === undefined ? undefined : r.headersMs - r.startMs,
          )}{" "}
          {aiUi("· 首事件")}{" "}
          {duration(
            r.firstFrameMs === undefined
              ? undefined
              : r.firstFrameMs - r.startMs,
          )}{" "}
          {aiUi("· 首公开文本")}{" "}
          {duration(
            r.firstPublicTextMs === undefined
              ? undefined
              : r.firstPublicTextMs - r.startMs,
          )}{" "}
          {aiUi("· 草稿送出")}{" "}
          {duration(
            r.firstDraftMs === undefined
              ? undefined
              : r.firstDraftMs - r.startMs,
          )}{" "}
          {aiUi("· 推理 token")} {r.usage.reasoning ?? aiUi("未知")}{" "}
          {aiUi("· 缓存命中 token")} {r.usage.cacheHit ?? aiUi("未知")}
        </p>
      ))}
      {client?.displays?.map((d) => (
        <p key={d.id}>
          {aiUi("浏览器显示确认 ·")} {d.shown ? aiUi("已确认") : aiUi("未确认")}{" "}
          · {duration(d.confirmedMs - d.receivedMs)} {aiUi("· ACK 往返")}{" "}
          {duration(d.ackCompletedMs - d.confirmedMs)}
        </p>
      ))}
      {phases
        .filter((p) => p.phase !== "local" && p.phase !== "tool")
        .map((p) => (
          <p key={p.id}>
            {label[p.phase]} · {duration(p.endMs - p.startMs)} · {p.status}
          </p>
        ))}
      {latency.omittedPhases > 0 && (
        <p>
          {aiUi("另有")} {latency.omittedPhases} {aiUi("个阶段超出记录上限。")}
        </p>
      )}
    </details>
  );
}
