import { z } from "zod";
import { localHarness } from "./local-harness.ts";
import { readProviderStream, ProviderStreamError, maxProviderPublicText } from "./provider-stream.ts";
import {
  agentEndpoint,
  type AgentConfig,
} from "../../contracts/research-agent.ts";
import {
  isDeepSeekThinking,
  reasoningBudget,
  reasoningTransport,
  requiresExplicitOpenAITransport,
} from "../../contracts/provider-reasoning.ts";

import type { Usage } from "./turn-budget.ts";
import {harnessFailure} from "../../contracts/research-harness.ts";
export type ProviderFailure=z.infer<typeof harnessFailure>;

export class AgentError extends Error {
  constructor(
    message: string,
    readonly incomplete = false,
    readonly usage?: Usage,
    readonly providerStop?: string,
    readonly failure:ProviderFailure="provider-protocol",
    readonly httpStatus?:number,
  ) {
    super(message);
  }
}
export const maxRounds = 12;
export const maxCalls = 24;

export const toolCall = z.object({
  id: z.string().min(1).max(256),
  type: z.literal("function"),
  function: z.object({
    name: z.string().min(1).max(128),
    arguments: z.string().max(80000),
  }),
});
const chatReply = z.object({
  choices: z
    .array(
      z.object({
        finish_reason: z.string().nullish(),
        message: z.object({
          content: z.string().max(maxProviderPublicText).nullish(),
          reasoning_content: z.string().max(245000).nullish(),
          tool_calls: z.array(toolCall).max(maxCalls).nullish(),
        }),
      }),
    )
    .min(1),
});
const responseItem = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("reasoning"),
    id: z.string().max(256),
    encrypted_content: z.string().min(1).max(245000),
    summary: z
      .array(
        z.object({
          type: z.literal("summary_text"),
          text: z.string().max(16000),
        }),
      )
      .max(16),
  }),
  z.object({
    type: z.literal("function_call"),
    id: z.string().max(256).optional(),
    call_id: toolCall.shape.id,
    name: toolCall.shape.function.shape.name,
    arguments: toolCall.shape.function.shape.arguments,
    status: z.literal("completed").optional(),
  }),
  z.object({
    type: z.literal("message"),
    id: z.string().max(256).optional(),
    role: z.literal("assistant"),
    status: z.literal("completed").optional(),
    content: z
      .array(
        z.discriminatedUnion("type", [
          z.object({
            type: z.literal("output_text"),
            text: z.string().max(maxProviderPublicText),
            annotations: z.array(z.unknown()).max(64).optional(),
          }),
          z.object({
            type: z.literal("refusal"),
            refusal: z.string().max(16000),
          }),
        ]),
      )
      .max(24),
  }),
]);
const responsesReply = z.object({
  status: z.string(),
  output: z.array(responseItem).max(64),
});
export type ModelMessage = z.infer<
  typeof chatReply
>["choices"][number]["message"] & { continuation?: unknown[]; usage?: Usage; providerStop?: string };
type Tool = {
  type: string;
  function: { name: string; description?: string; parameters: unknown };
};

export function providerEndpoint(config: AgentConfig) {
  localHarness(config);
  return reasoningTransport(config) === "responses"
    ? "https://api.openai.com/v1/responses"
    : agentEndpoint(config);
}

export function providerRequest(
  config: AgentConfig,
  messages: unknown[],
  tools?: Tool[],
  probe = false,
  policy?: { outputTokens: number; final: boolean; stream?: boolean },
) {
  if (requiresExplicitOpenAITransport(config) && tools?.length)
    throw new AgentError(
      "该模型需要 Responses 工具协议。请在模型设置中显式选择推理强度或模型默认，再开始研究。",
    );
  const budget = reasoningBudget(config, probe);
  const outputTokens = Math.min(
    budget.outputTokens,
    policy?.outputTokens ?? budget.outputTokens,
  );
  if (reasoningTransport(config) === "responses") {
    const input = messages.map((raw) => {
      const item = raw as Record<string, unknown>;
      if (item.type) return item;
      if (item.role === "tool")
        return {
          type: "function_call_output",
          call_id: item.tool_call_id,
          output: item.content,
        };
      return {
        role: item.role === "system" ? "developer" : item.role,
        content: item.content,
      };
    });
    return {
      model: config.model,
      input,
      store: false,
      ...(policy?.stream ? { stream: true } : {}),
      include: ["reasoning.encrypted_content"],
      ...(config.reasoning === "default"
        ? {}
        : { reasoning: { effort: config.reasoning } }),
      max_output_tokens: outputTokens,
      ...(tools && policy?.final ? { tool_choice: "none" as const } : {}),
      ...(tools
        ? {
            tools: tools.map((t) => ({
              type: "function",
              ...t.function,
              strict: false,
            })),
          }
        : {}),
    };
  }
  return {
    model: config.model,
    messages,
    ...(policy?.stream
      ? { stream: true, ...(config.provider!=="compatible"||config.compatibleStream==="events-usage"
            ? {stream_options:{include_usage:true}} : {}) }
      : {}),
    ...(tools && !(policy?.final && config.provider === "compatible")
      ? { tools }
      : {}),
    ...(tools && policy?.final && config.provider !== "compatible"
      ? { tool_choice: "none" as const }
      : {}),
    ...(config.provider === "openai"
      ? { max_completion_tokens: outputTokens }
      : { max_tokens: outputTokens }),
    ...(config.provider === "deepseek"
      ? {
          thinking: {
            type: isDeepSeekThinking(config) ? "enabled" : "disabled",
          },
          ...(isDeepSeekThinking(config) && config.reasoning !== "default"
            ? { reasoning_effort: config.reasoning }
            : {}),
        }
      : config.provider === "compatible" && config.reasoning !== undefined
        ? { reasoning_effort: config.reasoning }
        : {}),
  };
}

// Keep only protocol-required continuation within the current run; never put it in user history or logs.
export function continueModel(config: AgentConfig, message: ModelMessage) {
  if (message.continuation) return message.continuation;
  return [
    {
      role: "assistant",
      content: message.content ?? null,
      ...(message.tool_calls?.length ? { tool_calls: message.tool_calls } : {}),
      ...(config.provider === "deepseek" && message.reasoning_content != null
        ? { reasoning_content: message.reasoning_content }
        : {}),
    },
  ];
}

async function readJson(response: Response) {
  if (!response.ok) {
    await response.body?.cancel();
    const failure:ProviderFailure =
      response.status===401||response.status===403 ? "provider-auth" :
      response.status===429 ? "provider-rate-limit" :
      response.status>=500 ? "provider-server" : "provider-protocol";
    throw new AgentError(failure==="provider-rate-limit"?"模型服务已限流，请稍后再试。未自动重试。":`模型服务返回 ${response.status}，未自动重试。`,false,undefined,undefined,failure,response.status);
  }
  const reader = response.body?.getReader();
  if (!reader) throw new AgentError("模型未返回内容。");
  const decoder = new TextDecoder();
  let data = "",
    bytes = 0;
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) break;
    bytes += chunk.value.byteLength;
    if (bytes > 1024 * 1024) {
      await reader.cancel();
      throw new AgentError(
        "模型回复超过本地大小预算，请降低推理强度或缩小问题范围。",
      );
    }
    data += decoder.decode(chunk.value, { stream: true });
  }
  return JSON.parse(data + decoder.decode()) as unknown;
}

export async function readProvider(
  response: Response,
  config: AgentConfig,
  onText?: (text: string) => void,
  onFrame?: () => void,
): Promise<ModelMessage> {
  let data: unknown;
  let streamError = false;
  const streaming =
    response.ok &&
    Boolean(
      response.headers.get("content-type")?.includes("text/event-stream"),
    );
  try {
    data =
      response.ok &&
      response.headers.get("content-type")?.includes("text/event-stream")
        ? await readProviderStream(
            response,
            reasoningTransport(config),
            onText,
            onFrame,
          )
        : await readJson(response);
  } catch (error) {
    if (!streaming || error instanceof AgentError) throw error;
    streamError = true;
    data = {
      usage: error instanceof ProviderStreamError ? error.usage : undefined,
    };
  }
  const n = z
    .number()
    .int()
    .nonnegative()
    .max(Number.MAX_SAFE_INTEGER)
    .nullish();
  const rawUsage = z
    .object({
      usage: z
        .object({
          prompt_tokens: n,
          input_tokens: n,
          completion_tokens: n,
          prompt_cache_hit_tokens: n,
          prompt_cache_miss_tokens: n,
          prompt_tokens_details: z.object({ cached_tokens: n }).nullish(),
          input_tokens_details: z.object({ cached_tokens: n }).nullish(),
          output_tokens: n,
          completion_tokens_details: z
            .object({ reasoning_tokens: n })
            .nullish(),
          output_tokens_details: z.object({ reasoning_tokens: n }).nullish(),
        })
        .nullish(),
    })
    .safeParse(data);
  const u = rawUsage.success ? rawUsage.data.usage : undefined;
  const cacheHit =
    u?.prompt_cache_hit_tokens ??
    u?.prompt_tokens_details?.cached_tokens ??
    u?.input_tokens_details?.cached_tokens;
  const cacheMiss = u?.prompt_cache_miss_tokens;
  const usage: Usage = {
    input: u?.prompt_tokens ?? u?.input_tokens ?? null,
    ...(cacheHit != null ? { cacheHit } : {}),
    ...(cacheMiss != null ? { cacheMiss } : {}),
    completion: u?.completion_tokens ?? u?.output_tokens ?? null,
    reasoning:
      u?.completion_tokens_details?.reasoning_tokens ??
      u?.output_tokens_details?.reasoning_tokens ??
      null,
  };
  if (streamError)
    throw new AgentError(
      "模型流未完整结束或协议异常，未提交不完整回复。",
      true,
      usage,
      undefined,
      "provider-network-unknown-spend",
    );
  if (reasoningTransport(config) === "chat") {
    const { finish_reason, message } = chatReply.parse(data).choices[0];
    if (finish_reason === "length")
      throw new AgentError(
        "模型达到本次生成 token 上限，未提交不完整回复。请缩小问题或降低推理强度。",
        true,
        usage,
        finish_reason,
          "provider-length",
      );
    if (
      finish_reason != null &&
      finish_reason !== "stop" &&
      finish_reason !== "tool_calls"
    )
      throw new AgentError("模型生成未正常完成，未继续执行工具。", true, usage, finish_reason);
    if (
      (finish_reason === "stop" && message.tool_calls?.length) ||
      (finish_reason === "tool_calls" && !message.tool_calls?.length)
    )
      throw new AgentError(
        "模型结束状态与工具回执不一致，未继续执行。",
        true,
        usage,
      );
    if (
      isDeepSeekThinking(config) &&
      message.tool_calls?.length &&
      message.reasoning_content == null
    )
      throw new AgentError(
        "模型缺少思考模式的工具往返数据，已停止本轮，未自动关闭思考重试。",
      );
    return { ...message, usage, providerStop: finish_reason ?? undefined };
  }
  // Responses can stop without a final visible answer. Do not execute tools from an incomplete response.
  const header = z.object({ status: z.string(), incomplete_details:z.object({reason:z.string()}).nullish() }).parse(data);
  if (header.status !== "completed")
    throw new AgentError(
      "模型 Responses 请求未完整结束（可能达到 token 上限），未继续执行工具。",
      true,
      usage,
      header.status,
      header.status==="incomplete" && header.incomplete_details?.reason==="max_output_tokens" ? "provider-length" : header.status==="incomplete"&&!header.incomplete_details ? "provider-incomplete" : "provider-protocol",
    );
  const { output } = responsesReply.parse(data);
  const content: string[] = [];
  const calls: z.infer<typeof toolCall>[] = [];
  for (const item of output) {
    if (item.type === "function_call")
      calls.push({
        id: item.call_id,
        type: "function",
        function: { name: item.name, arguments: item.arguments },
      });
    if (item.type === "message")
      for (const part of item.content) {
        if (part.type === "refusal")
          throw new AgentError("模型拒绝回答，未继续执行工具。", true, usage);
        content.push(part.text);
      }
  }
  if (calls.length > maxCalls || content.join("\n").length > maxProviderPublicText)
    throw new AgentError("模型回复超过本次调用预算。");
  return {
    content: content.join("\n") || null,
    tool_calls: calls,
    continuation: output,
    usage,
    providerStop: header.status,
  };
}
