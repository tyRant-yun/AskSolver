import type { AgentConfig } from "../../contracts/research-agent.ts";

export function localInstance(env: NodeJS.ProcessEnv = process.env) {
  return env.ASKSOLVER_CODE_COACH === "2" || env.ASKSOLVER_LOCAL_HARNESS !== undefined ||
    env.ASKSOLVER_LOCAL_HARNESS_ENDPOINT !== undefined;
}

// Process-only. No option is accepted on a research request, saved profile,
// MCP call, URL or command line. Fail closed if only half the pin is present.
export function localHarness(
  config: AgentConfig,
  env: NodeJS.ProcessEnv = process.env,
) {
  const mode = env.ASKSOLVER_LOCAL_HARNESS;
  const endpoint = env.ASKSOLVER_LOCAL_HARNESS_ENDPOINT;
  if (!localInstance(env)) return;
  const match = endpoint?.match(/^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})\/(?:[a-zA-Z0-9_-]+\/)*chat\/completions$/);
  if (
    (env.ASKSOLVER_CODE_COACH === "2" && mode !== "grounded") ||
    (mode !== "original" && mode !== "compact" && mode !== "grounded") ||
    !match || Number(match[1]) > 65535 || Number(match[1]) === 80 ||
    config.provider !== "compatible" || config.endpoint !== endpoint ||
    config.profileId !== undefined || config.key !== "" ||
    env.NODE_USE_ENV_PROXY === "1" || process.execArgv.includes("--use-env-proxy") ||
    env.NODE_OPTIONS?.includes("--use-env-proxy")
  ) throw Error("隔离研究仅允许无凭据、无代理的指定本机模型接口，请检查实例设置。");
  return mode;
}

export function smallModel(config: AgentConfig) {
  const mode = localHarness(config);
  return mode === "original" ? undefined : mode;
}
