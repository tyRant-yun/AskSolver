import type { ResearchLatency } from "../../../contracts/research-latency";
const label = {
  profile: "模型配置",
  context: "本机上下文",
  knowledge: "知识预取",
  comparisonPrefetch: "对照研究预取检查",
  payload: "请求序列化",
  local: "本机读取与验证",
  tool: "工具处理",
  displayAck: "显示确认",
  finalize: "证据与结论整理",
};
const duration = (ms: number | undefined) =>
  ms === undefined
    ? "未观察"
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
        运行耗时 · 服务端 {duration(latency.elapsedMs)} · 模型{" "}
        {duration(providerMs)}
      </summary>
      <p>各阶段可能嵌套，不能累加。服务端与浏览器使用各自的相对时钟。</p>
      <button type="button" onClick={exportReceipt}>
        导出耗时 JSON
      </button>
      {client && (
        <p
          data-agent-client-latency
          data-first-draft-committed-ms={client.firstDraftCommittedMs}
          data-first-draft-received-ms={client.firstDraftReceivedMs}
          data-final-committed-ms={client.finalCommittedMs}
          data-done-received-ms={client.doneReceivedMs}
        >
          首次草稿 DOM 提交 {duration(client.firstDraftCommittedMs)} · 最终 DOM
          提交 {duration(client.finalCommittedMs)} · 结果序列化{" "}
          {duration(client.serverSerializationMs)}
        </p>
      )}
      {requests.map((r) => (
        <p key={r.id} data-agent-provider-latency={r.id}>
          {r.phase === "synthesis" ? "综合" : "模型"} #{r.id} · {r.status} ·{" "}
          {duration(r.endMs - r.startMs)} · 响应头{" "}
          {duration(
            r.headersMs === undefined ? undefined : r.headersMs - r.startMs,
          )}{" "}
          · 首事件{" "}
          {duration(
            r.firstFrameMs === undefined
              ? undefined
              : r.firstFrameMs - r.startMs,
          )}{" "}
          · 首公开文本{" "}
          {duration(
            r.firstPublicTextMs === undefined
              ? undefined
              : r.firstPublicTextMs - r.startMs,
          )}{" "}
          · 草稿送出{" "}
          {duration(
            r.firstDraftMs === undefined
              ? undefined
              : r.firstDraftMs - r.startMs,
          )}{" "}
          · 推理 token {r.usage.reasoning ?? "未知"} · 缓存命中 token{" "}
          {r.usage.cacheHit ?? "未知"}
        </p>
      ))}
      {client?.displays?.map((d) => (
        <p key={d.id}>
          浏览器显示确认 · {d.shown ? "已确认" : "未确认"} ·{" "}
          {duration(d.confirmedMs - d.receivedMs)} · ACK 往返{" "}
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
        <p>另有 {latency.omittedPhases} 个阶段超出记录上限。</p>
      )}
    </details>
  );
}
