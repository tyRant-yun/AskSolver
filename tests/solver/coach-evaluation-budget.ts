// This wrapper never reads credentials and never logs provider request bodies.
// Caps are engineering limits, not a promise of a monetary maximum.
export type Budget = {
  requests: number;
  inputBytes: number;
  outputTokens: number;
};
export type Grant = {
  provider: "openai" | "deepseek";
  model: string;
  budget: Budget;
};
export function requireGrant(env: NodeJS.ProcessEnv): Grant {
  const {
    COACH_EVAL_PROVIDER: p,
    COACH_EVAL_MODEL: model,
    COACH_EVAL_APPROVAL: approval,
  } = env;
  if (
    (p !== "openai" && p !== "deepseek") ||
    !model ||
    approval !== "I_APPROVE_PAID_COACH_EVAL"
  )
    throw Error(
      "Live evaluation requires explicit provider, model, approval and caps",
    );
  function cap(name: string, max: number) {
    const n = Number(env[name]);
    if (!Number.isSafeInteger(n) || n < 1 || n > max)
      throw Error("Missing or invalid cap: " + name);
    return n;
  }
  return {
    provider: p,
    model,
    budget: {
      requests: cap("COACH_EVAL_MAX_REQUESTS", 168),
      inputBytes: cap("COACH_EVAL_MAX_INPUT_BYTES", 20_000_000),
      outputTokens: cap("COACH_EVAL_MAX_OUTPUT_TOKENS", 1_000_000),
    },
  };
}
export function restrictFetch(
  original: typeof fetch,
  grant?: Grant,
  observe?: (body: unknown) => void,
) {
  const usage: Budget = { requests: 0, inputBytes: 0, outputTokens: 0 };
  let denied = 0;
  const reject = () => {
    denied++;
    throw Error(
      "Coach evaluation outbound request refused by explicit budget/endpoint guard",
    );
  };
  const send: typeof fetch = (input, init) => {
    const url = new URL(
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url,
    );
    if (
      ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) &&
      url.protocol === "http:"
    )
      return original(input, init);
    const allowed =
      grant?.provider === "openai"
        ? [
            "https://api.openai.com/v1/responses",
            "https://api.openai.com/v1/chat/completions",
          ]
        : ["https://api.deepseek.com/chat/completions"];
    if (
      !grant ||
      !allowed.includes(url.href) ||
      init?.method !== "POST" ||
      typeof init.body !== "string"
    )
      return reject();
    let body: any;
    try {
      body = JSON.parse(init.body);
    } catch {
      return reject();
    }
    const output =
      body.max_output_tokens ?? body.max_completion_tokens ?? body.max_tokens;
    const bytes = Buffer.byteLength(init.body, "utf8");
    if (
      body.model !== grant.model ||
      !Number.isSafeInteger(output) ||
      output < 1 ||
      usage.requests + 1 > grant.budget.requests ||
      usage.inputBytes + bytes > grant.budget.inputBytes ||
      usage.outputTokens + output > grant.budget.outputTokens
    )
      return reject();
    usage.requests++;
    usage.inputBytes += bytes;
    usage.outputTokens += output;
    observe?.(body);
    // Disallow redirect to any other origin, even if the provider changes its endpoint.
    return original(input, { ...init, redirect: "error" });
  };
  return { send, receipt: () => ({ ...usage, denied }) };
}
