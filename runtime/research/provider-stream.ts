import { z } from "zod";

// Reconstruct the same bounded completion object used by the non-stream
// transport. Only public assistant content can enter the preview callback.
const maxWireBytes = 8 * 1024 * 1024;
const maxFrameBytes = 1024 * 1024;
// Bounded raw answer; the application separately labels its 16k-character display limit.
export const maxProviderPublicText = 96000;
const maxReasoning = 245000;

export class ProviderStreamError extends Error {
  constructor(readonly usage?: unknown) {
    super("provider stream incomplete or invalid");
  }
}

async function* frames(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) throw new ProviderStreamError();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let buffer = "",
    bytes = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > maxWireBytes) throw new ProviderStreamError();
      buffer += decoder.decode(chunk.value, { stream: true });
      let delimiter: RegExpExecArray | null;
      while ((delimiter = /\r?\n\r?\n/.exec(buffer))) {
        const event = buffer.slice(0, delimiter.index);
        buffer = buffer.slice(delimiter.index + delimiter[0].length);
        if (event.length > maxFrameBytes) throw new ProviderStreamError();
        const data = event
          .split(/\r?\n/)
          .flatMap((line) =>
            line.startsWith("data:") ? [line.slice(5).replace(/^ /, "")] : [],
          )
          .join("\n");
        if (data) yield data;
      }
      if (buffer.length > maxFrameBytes) throw new ProviderStreamError();
    }
    if ((buffer + decoder.decode()).trim()) throw new ProviderStreamError();
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

const toolDelta = z.object({
  index: z.number().int().min(0).max(23),
  id: z.string().max(256).optional(),
  type: z.literal("function").optional(),
  function: z
    .object({
      name: z.string().max(128).optional(),
      arguments: z.string().max(80000).optional(),
    })
    .optional(),
});
const chatChunk = z.object({
  choices: z
    .array(
      z.object({
        index: z.literal(0),
        finish_reason: z.string().nullish(),
        delta: z.object({
          role: z.literal("assistant").optional(),
          content: z.string().nullish(),
          reasoning_content: z.string().nullish(),
          tool_calls: z.array(toolDelta).max(24).nullish(),
        }),
      }),
    )
    .max(1),
  usage: z.unknown().optional(),
});
type DraftCall = {
  id?: string;
  type?: "function";
  function: { name: string; arguments: string };
};

export async function readProviderStream(
  response: Response,
  protocol: "chat" | "responses",
  onText?: (text: string) => void,
  onFrame?: () => void,
): Promise<unknown> {
  let content = "";
  function appendText(delta: string) {
    content += delta;
    if (content.length > maxProviderPublicText) throw new ProviderStreamError();
    onText?.(content);
  }
  if (protocol === "responses") {
    const completedReasoning = new Map<string, unknown>();
    // response.completed contains the canonical final output and usage.
    // Never treat output_text.done as a successful whole response.
    for await (const frame of frames(response)) {
      onFrame?.();
      if (frame === "[DONE]") break;
      const item = z
        .object({
          type: z.string(),
          delta: z.string().optional(),
          response: z.unknown().optional(),
          item: z.unknown().optional(),
        })
        .parse(JSON.parse(frame));
      if (item.type === "response.output_text.delta") {
        if (item.delta === undefined) throw new ProviderStreamError();
        appendText(item.delta);
      } else if (item.type === "response.output_item.done") {
        const parsed = z
          .object({
            type: z.literal("reasoning"),
            id: z.string().max(256),
            encrypted_content: z.string().min(1).max(maxReasoning),
          })
          .safeParse(item.item);
        if (parsed.success)
          completedReasoning.set(parsed.data.id, parsed.data.encrypted_content);
      } else if (
        [
          "response.completed",
          "response.incomplete",
          "response.failed",
        ].includes(item.type)
      ) {
        const status = z
          .object({ status: z.string(), usage: z.unknown().optional() })
          .safeParse(item.response);
        if (!status.success || "response." + status.data.status !== item.type)
          throw new ProviderStreamError(
            status.success ? status.data.usage : undefined,
          );
        // Some stateless streams supply encrypted reasoning on item.done.
        // Bind it only to the same final output item identity.
        const final = z
          .object({ output: z.array(z.unknown()) })
          .passthrough()
          .safeParse(item.response);
        if (!final.success) return item.response;
        return {
          ...final.data,
          output: final.data.output.map((raw) => {
            const part = z
              .object({
                type: z.literal("reasoning"),
                id: z.string().max(256),
                encrypted_content: z.string().nullish(),
              })
              .passthrough()
              .safeParse(raw);
            const encrypted = part.success
              ? completedReasoning.get(part.data.id)
              : undefined;
            return part.success && !part.data.encrypted_content && encrypted
              ? { ...part.data, encrypted_content: encrypted }
              : raw;
          }),
        };
      } else if (item.type === "error") throw new ProviderStreamError();
    }
    throw new ProviderStreamError();
  }
  const calls = new Map<number, DraftCall>();
  let reasoning = "",
    seenReasoning = false,
    finish: string | null | undefined,
    usage: unknown;
  for await (const frame of frames(response)) {
    onFrame?.();
    if (frame === "[DONE]") {
      if (
        !finish ||
        (finish === "tool_calls" && !calls.size) ||
        (finish === "stop" && calls.size)
      )
        throw new ProviderStreamError(usage);
      const ordered = [...calls.entries()].sort((a, b) => a[0] - b[0]);
      if (
        ordered.some(([i], index) => i !== index) ||
        new Set(ordered.map(([, c]) => c.id)).size !== ordered.length
      )
        throw new ProviderStreamError(usage);
      return {
        choices: [
          {
            finish_reason: finish,
            message: {
              content: content || null,
              ...(seenReasoning ? { reasoning_content: reasoning } : {}),
              ...(calls.size ? { tool_calls: ordered.map(([, c]) => c) } : {}),
            },
          },
        ],
        usage,
      };
    }
    const part = chatChunk.parse(JSON.parse(frame));
    if (part.usage != null) usage = part.usage;
    if (!part.choices.length) continue;
    if (finish) throw new ProviderStreamError(usage);
    const choice = part.choices[0],
      d = choice.delta;
    if (d.content) appendText(d.content);
    if (d.reasoning_content != null) {
      seenReasoning = true;
      reasoning += d.reasoning_content;
      if (reasoning.length > maxReasoning) throw new ProviderStreamError(usage);
    }
    for (const call of d.tool_calls ?? []) {
      const item = calls.get(call.index) ?? {
        function: { name: "", arguments: "" },
      };
      if (call.id !== undefined && item.id !== undefined && item.id !== call.id)
        throw new ProviderStreamError(usage);
      item.id ??= call.id;
      item.type ??= call.type;
      item.function.name += call.function?.name ?? "";
      item.function.arguments += call.function?.arguments ?? "";
      if (
        item.function.name.length > 128 ||
        item.function.arguments.length > 80000
      )
        throw new ProviderStreamError(usage);
      calls.set(call.index, item);
    }
    finish = choice.finish_reason;
  }
  throw new ProviderStreamError(usage);
}
