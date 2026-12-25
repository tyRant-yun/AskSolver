import {
  closeSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  unlinkSync,
  writeSync,
} from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { infraCounterFields, infraCounters } from "./infra-counters.ts";

export const agentTraceFolder = "agent-dev-traces";
const traceName = /^turn-[a-f0-9-]{36}-[0-9]{13}-[a-f0-9-]{36}\.jsonl$/;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const day = 24 * 60 * 60 * 1000;
const defaultLimits = {
  files: 12,
  bytes: 1024 * 1024,
  ageMs: 7 * day,
  events: 384,
  payloadBytes: 32 * 1024,
};
type Limits = typeof defaultLimits;
const marker = "[REDACTED]";
const opaqueField =
  /^(?:authorization|auth|apikey|apikeys|key|token|accesstoken|refreshtoken|clientsecret|secret|password|passwd|credential|credentials|cookie|setcookie|privatekey|sessiontoken|bearer|reasoningcontent|reasoning|reasoningtext|reasoningdetails|reasoningsummary|chainofthought|hiddenreasoning|encryptedcontent|system|systemprompt|systeminstructions|systemmessage|developer|developerprompt|developerinstructions|developermessage|privatethought|thoughtprocess)$/i;
const fieldPattern =
  /(["']?)(?:authorization|auth|api[_-]?keys?|key|token|access[_-]?token|refresh[_-]?token|client[_-]?secret|secret|password|passwd|credentials?|cookie|set[_-]?cookie|private[_-]?key|session[_-]?token|bearer|reasoning(?:[_-]?(?:content|text|details|summary))?|chain[_-]?of[_-]?thought|hidden[_-]?reasoning|encrypted[_-]?content|system(?:[_-]?(?:prompt|instructions|message))?|developer(?:[_-]?(?:prompt|instructions|message))?)\1\s*[:=]\s*(?:"(?:\\.|[^"\\])*(?:"|$)|'(?:\\.|[^'\\])*(?:'|$)|(?:Bearer\s+)?[^\s,;}\]]+)/gi;
const textPatterns = [
  /\bBearer\s+[A-Za-z0-9._~+\/=-]{4,}/gi,
  /\b(?:sk-(?:proj-|svcacct-)?|sk_|pk_live_|gh[pousr]_|github_pat_|xox[baprs]-|AIza|AKIA|ASIA|gsk_|hf_|xai-)[A-Za-z0-9_-]{8,}/g,
  /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{4,}/g,
  /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----[\s\S]*?(?:-----END (?:[A-Z]+ )*PRIVATE KEY-----|$)/gi,
  /\bhttps?:\/\/[^\s/@:]+:[^\s/@]+@/gi,
  /(?:\?|&)(?:api[_-]?key|token|access[_-]?token|secret|password|signature|sig)=[^&#\s]+/gi,
];
function bytePrefix(value: string, cap: number) {
  const b = Buffer.from(value);
  if (b.length <= cap) return value;
  let i = cap;
  while (i > 0 && (b[i] & 0xc0) === 0x80) i--;
  return b.subarray(0, i).toString("utf8");
}
function privateEchoes(values: readonly string[]) {
  const phrases = new Set<string>();
  const short = new Set<string>();
  // In-memory only. No private text or derivatives are serialized. Overlap
  // makes copied prompt fragments detectable, while bounded work limits cost.
  const shortPhrase = new Set<string>();
  function add(items: readonly string[]) {
    for (const value of items) {
      const normalized = value.replace(/\s+/g, " ");
      if (normalized.length >= 48) {
        for (
          let i = 0;
          i + 48 <= normalized.length && phrases.size < 12000;
          i += 24
        )
          phrases.add(normalized.slice(i, i + 48));
        if (phrases.size < 12032) {
          phrases.add(normalized.slice(-48));
          phrases.add(normalized.slice(0, 48));
        }
      } else if (normalized.length >= 8 && shortPhrase.size < 256)
        shortPhrase.add(normalized);
      else if (normalized.length && short.size < 256) short.add(normalized);
    }
  }
  add(values);
  function contains(text: string) {
    const value = text.replace(/\s+/g, " ");
    if (short.has(value)) return true;
    for (const phrase of shortPhrase) if (value.includes(phrase)) return true;
    if (phrases.size)
      for (let i = 0; i + 48 <= value.length; i++)
        if (phrases.has(value.slice(i, i + 48))) return true;
    return false;
  }
  return { add, contains };
}

export type TracePayload = {
  text: string;
  originalBytes: number;
  retainedBytes: number;
  redacted: boolean;
  truncated: boolean;
  representation: "original" | "redacted" | "prefix";
};
/** Never accept a provider response object wholesale. Every payload has an explicit origin. */
export function traceSanitizer(
  secret: string,
  internal: readonly string[],
  limit: number,
) {
  const variants = new Set<string>();
  if (secret) {
    variants.add(secret);
    variants.add(JSON.stringify(secret).slice(1, -1));
    variants.add(encodeURIComponent(secret));
    if (secret.length >= 8)
      variants.add(Buffer.from(secret).toString("base64"));
  }
  const internalEcho = privateEchoes(internal).contains;
  const ephemeralEcho = privateEchoes([]);
  const privateEcho = ephemeralEcho.contains;
  const approvedPayloads = new WeakSet<object>();
  function filterString(value: string): string {
    // Whole-field withholding is safer than logging a partial internal prompt.
    if (internalEcho(value) || privateEcho(value))
      return "[REDACTED internal content echo]";
    let text = value;
    // Normal API keys are at least eight characters. A shorter configured
    // credential can still be a valid local password: never record it verbatim.
    for (const key of variants) if (key) text = text.split(key).join(marker);
    for (const pattern of textPatterns) text = text.replace(pattern, marker);
    text = text.replace(fieldPattern, marker);
    return text;
  }
  function redactString(value: string): string {
    const filtered = filterString(value);
    // Decode only to detect sensitive escapes. Preserve benign wire text byte
    // for byte; run this at every nested string, not just the outer JSON.
    let decoded = value.replace(/\\u([0-9a-f]{4})/gi, (_, hex: string) =>
      String.fromCharCode(parseInt(hex, 16)),
    );
    decoded = decoded.replace(/(?:%[0-9a-f]{2})+/gi, (part) => {
      try {
        return decodeURIComponent(part);
      } catch {
        return part;
      }
    });
    if (decoded !== value) {
      const clean = filterString(decoded);
      if (clean !== decoded) return clean;
    }
    return filtered;
  }
  function scrub(value: unknown, depth: number): unknown {
    if (depth > 12) return "[REDACTED depth limit]";
    if (typeof value === "string") {
      if (depth < 8 && /^[\s]*[\[{]/.test(value)) {
        try {
          const parsed = JSON.parse(value);
          const next = scrub(parsed, depth + 1);
          const serialized = JSON.stringify(next);
          // Retain exact nested serialized text when no content was changed.
          if (JSON.stringify(parsed) === serialized) return redactString(value);
          return serialized;
        } catch {
          /* A truncated JSON prefix still needs the text/credential filters. */
        }
      }
      return redactString(value);
    }
    if (Array.isArray(value)) return value.map((v) => scrub(v, depth + 1));
    if (value !== null && typeof value === "object") {
      const item = value as Record<string, unknown>;
      if (
        item.role === "system" ||
        item.role === "developer" ||
        (typeof item.type === "string" &&
          /^(?:reasoning|reasoning_text|summary_text|encrypted_content|private_reasoning)$/.test(
            item.type,
          ))
      )
        return marker;
      return Object.fromEntries(
        Object.entries(value).map(([k, v]) => {
          const field = redactString(k);
          return [
            field,
            opaqueField.test(k.replace(/[_\-.\s]/g, ""))
              ? marker
              : scrub(v, depth + 1),
          ];
        }),
      );
    }
    return value;
  }
  return {
    addPrivateEchoes(values: readonly string[]) {
      ephemeralEcho.add(values);
    },
    payload(raw: string, json = false): TracePayload {
      let clean = redactString(raw);
      if (json) {
        // Parsing handles escaped field names, quoted JSON, deep arrays and
        // credentials hidden under arbitrary keys. Preserve raw argument
        // spacing/ordering byte-for-byte when sanitization changes nothing.
        try {
          const parsed = JSON.parse(raw);
          const sanitized = JSON.stringify(scrub(parsed, 0));
          if (sanitized !== JSON.stringify(parsed)) clean = sanitized;
          // Keep unaffected fields when the sensitive nested value was
          // removed. If an echo still spans the result, withhold the whole.
          if (internalEcho(clean) || privateEcho(clean))
            clean = "[REDACTED internal content echo]";
        } catch {
          /* Malformed JSON was already filtered as text. */
        }
      }
      const redacted = clean !== raw,
        truncated = Buffer.byteLength(clean) > limit;
      const text = bytePrefix(clean, limit);
      const result: TracePayload = Object.freeze({
        text,
        originalBytes: Buffer.byteLength(raw),
        retainedBytes: Buffer.byteLength(text),
        redacted,
        truncated,
        representation: truncated
          ? "prefix"
          : redacted
            ? "redacted"
            : "original",
      });
      approvedPayloads.add(result);
      return result;
    },
    ownsPayload(value: unknown): value is TracePayload {
      return (
        typeof value === "object" &&
        value !== null &&
        approvedPayloads.has(value)
      );
    },
    text(value: string, cap = 256) {
      return bytePrefix(redactString(value), cap);
    },
  };
}
type Event = Record<string, unknown> & {
  event: string;
  round?: number;
  callId?: string;
};
const eventFields: Record<string, readonly string[]> = {
  "turn-start": [
    "provider",
    "model",
    "reasoning",
    "configuredReasoning",
    "budgetProfile",
    "effectiveBudget",
    "outbound",
    "retentionDays",
  ],
  "provider-request": [
    "round",
    "phase",
    "bodyBytes",
    "messageCount",
    "outputTokens",
    "timeoutMs",
    "includedToolReplies",
    "wireBytes",
  ],
  "provider-response": [
    "round",
    "httpStatus",
    "transport",
    "elapsedMs",
    "status",
    "stop",
    "usage",
    "publicText",
    "toolCalls",
    "errorKind",
    "error",
    "partial",
  ],
  "tool-call": ["round", "index", "callId", "name", "arguments"],
  "tool-reply-prepared": [
    "round",
    "index",
    "callId",
    "name",
    "elapsedMs",
    "ok",
    "reused",
    "primaryExecuted",
    "status",
    "code",
    "payload",
  ],
  "tool-disposition": [
    "round",
    "index",
    "callId",
    "elapsedMs",
    "status",
    "reason",
  ],
  "infra-summary": infraCounterFields,
  "turn-error": ["round", "status", "errorKind", "error"],
  "turn-end": [
    "status",
    "stop",
    "providerRequests",
    "semanticCalls",
    "elapsedMs",
  ],
};
const safeLabels: Record<string, readonly string[]> = {
  status: [
    "ok",
    "error",
    "cancelled",
    "deadline",
    "not-executed",
    "complete",
    "partial",
    "trace-metadata-unavailable",
  ],
  phase: ["synthesis", "model"],
  transport: ["sse", "json"],
  provider: ["deepseek", "openai", "compatible"],
  stop: [
    "stop",
    "tool_calls",
    "length",
    "completed",
    "answer",
    "request-limit",
    "semantic-limit",
    "local-limit",
    "time-limit",
    "completion-limit",
    "no-progress",
    "provider-incomplete",
    "provider-error",
  ],
  reason: [
    "final-or-review-tools-forbidden",
    "duplicate-call-id",
    "no-reply-prepared",
  ],
  errorKind: [
    "agent-or-provider",
    "execution-or-transport",
    "provider-protocol",
    "transport-or-protocol",
  ],
  outbound: ["metadata-and-tool-reply-references-only"],
};
/** Sink-side allowlist: an accidental future raw response, credentials object,
 * extra private field or caller-fabricated payload cannot bypass the sanitizer. */
function projectEvent(
  value: Event,
  sanitize: ReturnType<typeof traceSanitizer>,
): Event | undefined {
  if (!Object.hasOwn(eventFields, value.event)) return;
  if (value.event === "infra-summary")
    return { event: "infra-summary", ...infraCounters(value) };
  const result: Event = { event: value.event };
  const scalar = (key: string, x: unknown) =>
    typeof x === "string"
      ? safeLabels[key]?.includes(x)
        ? x
        : sanitize.text(x, key === "error" ? 512 : 256)
      : typeof x === "boolean" ||
          x === null ||
          (typeof x === "number" && Number.isFinite(x))
        ? x
        : undefined;
  for (const key of eventFields[value.event]) {
    const input = value[key];
    if (["publicText", "arguments", "payload"].includes(key)) {
      result[key] =
        input === null
          ? null
          : sanitize.ownsPayload(input)
            ? input
            : input === undefined
              ? undefined
              : { representation: "omitted", reason: "unsafe-unbound-payload" };
    } else if (key === "usage" && input && typeof input === "object") {
      result[key] = Object.fromEntries(
        ["input", "completion", "reasoning", "cacheHit", "cacheMiss"].map(
          (k) => {
            const n = (input as Record<string, unknown>)[k];
            return [
              k,
              typeof n === "number" && Number.isFinite(n) && n >= 0 ? n : null,
            ];
          },
        ),
      );
    } else if (key === "wireBytes" && input && typeof input === "object") {
      // Fixed, numeric-only byte bins from actual serialized request. Never
      // permit the arbitrary extra properties of a future trace caller.
      result[key]=Object.fromEntries([
        "totalBytes","toolSchemas","toolDescriptions","toolMetadata","systemMessages",
        "visibleHistory","currentEvidence","localKnowledge","prefetchedEvidence",
        "recoveredEvidence","currentQuestion","toolReplies","continuation","remainder",
      ].flatMap(k=>{
        const n=(input as Record<string,unknown>)[k];
        return typeof n==="number"&&Number.isSafeInteger(n)&&n>=0?[[k,n]]:[];
      }));
    } else if (key === "includedToolReplies" && Array.isArray(input)) {
      result[key] = input.slice(0, 256).flatMap((item) =>
        item && typeof item === "object" && typeof item.callId === "string"
          ? [
              {
                callId: sanitize.text(item.callId),
                round:
                  typeof item.round === "number" && Number.isFinite(item.round)
                    ? item.round
                    : undefined,
                index:
                  typeof item.index === "number" && Number.isFinite(item.index)
                    ? item.index
                    : undefined,
              },
            ]
          : [],
      );
    } else result[key] = scalar(key, input);
  }
  return result;
}
type Context = {
  provider: string;
  model: string;
  reasoning?: string;
  configuredReasoning?: string;
  budgetProfile?: string;
  effectiveBudget?: string;
  secret: string;
  internalPrompt: string;
};
export type AgentTraceFactory = ReturnType<typeof agentDevTrace>;
export type AgentDevTurn = NonNullable<ReturnType<AgentTraceFactory>>;
function traceEntries(home: string) {
  try {
    const h = lstatSync(home);
    if (!h.isDirectory() || h.isSymbolicLink()) return [];
    return readdirSync(home, { withFileTypes: true })
      .filter((x) => x.isFile() && traceName.test(x.name))
      .flatMap((x) => {
        const path = join(home, x.name);
        try {
          const s = lstatSync(path);
          return s.isFile() && !s.isSymbolicLink()
            ? [{ path, mtime: s.mtimeMs, bytes: s.size }]
            : [];
        } catch {
          return [];
        }
      })
      .sort((a, b) => b.mtime - a.mtime);
  } catch {
    return [];
  }
}
// Called at product startup whether enabled or not; does not create a folder
// and only removes expired files created by this feature.
export function maintainAgentDevTraces(workspace: string, now = Date.now()) {
  for (const row of traceEntries(join(workspace, agentTraceFolder)))
    if (now - row.mtime > defaultLimits.ageMs)
      try {
        unlinkSync(row.path);
      } catch {
        /* best effort */
      }
}
export function inspectAgentDevTraces(workspace: string, clear = false) {
  const directory = join(workspace, agentTraceFolder),
    rows = traceEntries(directory);
  let available = false;
  try {
    const stat = lstatSync(directory);
    available = stat.isDirectory() && !stat.isSymbolicLink();
  } catch {
    /* no trace folder */
  }
  let removed = 0,
    failed = 0;
  if (clear)
    for (const row of rows)
      try {
        unlinkSync(row.path);
        removed++;
      } catch {
        failed++;
      }
  return {
    directory,
    available,
    files: rows.length,
    bytes: rows.reduce((sum, row) => sum + row.bytes, 0),
    removed,
    failed,
  };
}
export function agentDevTrace(
  workspace: string,
  enabled: boolean,
  options?: Partial<Limits>,
  clock = Date.now,
) {
  if (!enabled) return () => undefined;
  const limits = { ...defaultLimits, ...options };
  const home = join(workspace, agentTraceFolder);
  const live = new Set<string>();
  const entries = () => traceEntries(home);
  function prune() {
    const now = clock(),
      closed = entries().filter((row) => !live.has(row.path));
    const keep = Math.max(0, limits.files - live.size - 1);
    for (const [index, row] of closed.entries())
      if (index >= keep || now - row.mtime > limits.ageMs)
        try {
          unlinkSync(row.path);
        } catch {
          /* non-authoritative */
        }
  }
  return (
    turnId: string,
    context: Context,
  ):
    | {
        sanitize: ReturnType<typeof traceSanitizer>;
        append: (value: Event) => void;
        close: (receipt: Event) => void;
      }
    | undefined => {
    if (!uuid.test(turnId) || live.size >= limits.files) return;
    let fd: number | undefined, path: string | undefined;
    try {
      mkdirSync(home, { recursive: true, mode: 0o700 });
      const stat = lstatSync(home);
      if (!stat.isDirectory() || stat.isSymbolicLink()) return;
      prune();
      if (entries().length >= limits.files) return;
      path = join(
        home,
        "turn-" +
          turnId.toLowerCase() +
          "-" +
          String(clock()).padStart(13, "0") +
          "-" +
          randomUUID() +
          ".jsonl",
      );
      fd = openSync(path, "wx", 0o600);
      live.add(path);
      const opened = fd,
        file = path;
      let count = 0,
        size = 0,
        blocked = false,
        closed = false,
        payloadLimited = false;
      const sanitize = traceSanitizer(
        context.secret,
        [context.internalPrompt],
        limits.payloadBytes,
      );
      const metadataCap = Math.max(0, limits.bytes - 2048);
      const payloadCap = Math.max(
        0,
        metadataCap - Math.min(128 * 1024, Math.floor(metadataCap / 4)),
      );
      function write(value: Event, cap: number, force = false) {
        if (closed) return;
        const line =
          JSON.stringify({
            schema: "asksolver-agent-dev-trace/1",
            turnId,
            at: new Date(clock()).toISOString(),
            ...value,
          }) + "\n";
        const bytes = Buffer.byteLength(line);
        if (
          size + bytes > cap ||
          (!force && count >= limits.events) ||
          bytes > 128 * 1024
        )
          return false;
        // Check file size before append: no overwrite of a changed/deleted pathname.
        if (fstatSync(opened).size !== size) throw Error("trace file changed");
        if (writeSync(opened, line, null, "utf8") !== bytes)
          throw Error("incomplete trace write");
        size += bytes;
        count++;
        return true;
      }
      function append(value: Event) {
        if (closed || blocked) return;
        try {
          const projected = projectEvent(value, sanitize);
          if (!projected) return;
          value = projected;
          // Reserve space for actual call/response and terminal metadata even
          // after verbose tool payloads fill the content budget.
          if (!payloadLimited && write(value, payloadCap) === true) return;
          if (!payloadLimited) {
            payloadLimited = true;
            write(
              {
                event: "payload-limit",
                reason: "content-budget",
                round: value.round,
              },
              metadataCap,
              true,
            );
          }
          const order = { ...value };
          for (const key of ["publicText", "arguments", "payload"]) {
            const raw = order[key];
            if (raw && typeof raw === "object" && "originalBytes" in raw)
              order[key] = {
                originalBytes: raw.originalBytes,
                retainedBytes: 0,
                truncated: true,
                representation: "omitted",
                reason: "trace-content-budget",
              };
          }
          if (write(order, metadataCap) !== true) {
            blocked = true;
            write(
              {
                event: "trace-limit",
                reason: "size-or-event-budget",
                round: value.round,
              },
              limits.bytes - 1024,
              true,
            );
          }
        } catch {
          blocked = true;
        }
      }
      function close(receipt: Event) {
        if (closed) return;
        try {
          const projected = projectEvent(receipt, sanitize);
          if (projected) write(projected, limits.bytes, true);
        } catch {
          /* Trace does not affect the reply. */
        }
        closed = true;
        try {
          closeSync(opened);
        } catch {
          /* best effort */
        }
        live.delete(file);
      }
      append({
        event: "turn-start",
        provider: sanitize.text(context.provider),
        model: sanitize.text(context.model),
        reasoning:
          context.reasoning === undefined
            ? "default"
            : sanitize.text(context.reasoning),
        configuredReasoning:
          context.configuredReasoning === undefined
            ? "default"
            : sanitize.text(context.configuredReasoning),
        budgetProfile:
          context.budgetProfile === undefined
            ? undefined
            : sanitize.text(context.budgetProfile),
        effectiveBudget:
          context.effectiveBudget === undefined
            ? undefined
            : sanitize.text(context.effectiveBudget),
        outbound: "metadata-and-tool-reply-references-only",
        retentionDays: limits.ageMs / day,
      });
      return { sanitize, append, close };
    } catch {
      if (fd !== undefined)
        try {
          closeSync(fd);
        } catch {}
      if (path) live.delete(path);
      return undefined;
    }
  };
}
