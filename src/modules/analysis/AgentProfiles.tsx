import { useEffect, useState } from "react";
import { z } from "zod";
import {
  agentConfig,
  agentEndpoint,
  type AgentConfig,
} from "../../../contracts/research-agent";
import {
  profileList,
  type ProfileList,
} from "../../../contracts/agent-profiles";
import {
  reasoningChoices,
  reasoningLabel,
  reasoningEffort,
  reasoningBudget,
  reasoningTransport,
  requiresExplicitOpenAITransport,
} from "../../../contracts/provider-reasoning";
import {
  researchBudgetLimits,
  researchBudgetMode,
} from "../../../contracts/research-budget";
import { connectAnalysis } from "./client";
import "./agent-profiles.css";

const initial: AgentConfig = { provider: "openai", model: "", key: "" };
const providers = agentConfig.shape.provider;
const connection = z.strictObject({ connected: z.literal(true) });
const response = z.discriminatedUnion("ok", [
  z.strictObject({
    ok: z.literal(true),
    data: z.union([profileList, connection]),
  }),
  z.strictObject({ ok: z.literal(false), message: z.string() }),
]);
const failed = "无法访问本机模型配置，请检查桌面连接。";

async function request(body: unknown) {
  try {
    const { token } = await connectAnalysis();
    const r = await fetch("/api/research/profiles", {
      mode: "same-origin",
      redirect: "error",
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-riverline-session": token,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(75000),
    });
    const result = response.parse(await r.json());
    if (r.ok || !result.ok) return result;
  } catch {
    // Do not expose network or validation diagnostics from credential requests.
  }
  return { ok: false as const, message: failed };
}

export function useAgentProfiles() {
  const [config, edit] = useState<AgentConfig>(initial);
  const [list, setList] = useState<ProfileList>();
  const [selected, select] = useState("");
  const [name, rename] = useState("");
  const [pending, wait] = useState("正在读取本机配置…");
  const [notice, notify] = useState("");
  const [deleting, confirmDelete] = useState(false);
  const [problem, warn] = useState("");

  function choose(id: string, data = list) {
    const item = data?.items.find((p) => p.id === id);
    select(item?.id ?? "");
    rename(item?.name ?? "");
    edit(
      item
        ? {
            profileId: item.id,
            provider: item.provider,
            model: item.model,
            endpoint: item.endpoint,
            reasoning: item.reasoning,
            researchBudget: item.researchBudget,
            key: "",
          }
        : initial,
    );
    confirmDelete(false);
    notify("");
  }

  useEffect(() => {
    let current = true;
    void request({ action: "list" }).then((result) => {
      if (!current) return;
      wait("");
      if (!result.ok || !("items" in result.data)) {
        warn(result.ok ? failed : result.message);
        return;
      }
      const data = result.data;
      setList(data);
      if (data.defaultId) choose(data.defaultId, data);
    });
    return () => {
      current = false;
    };
  }, []);

  function setConfig(next: AgentConfig) {
    const changed =
      next.provider !== config.provider || next.endpoint !== config.endpoint;
    if (changed) edit({ ...next, profileId: undefined, key: "" });
    else if (next.key !== config.key) edit({ ...next, profileId: undefined });
    else edit(next);
    confirmDelete(false);
    notify(changed ? "已清除本次密钥。更改只在本页生效，除非保存。" : "");
  }

  async function run(action: "save" | "delete" | "test") {
    if (pending) return;
    if (action === "delete" && !deleting) {
      confirmDelete(true);
      notify("再次点击确认删除本机配置和密钥。对话记录会保留。");
      return;
    }
    confirmDelete(false);
    wait(action === "test" ? "正在测试连接…" : "正在更新本机配置…");
    const result = await request(
      action === "test"
        ? { action, config }
        : action === "delete"
          ? { action, id: selected }
          : { action, id: selected || undefined, config, name },
    );
    wait("");
    if (!result.ok) return notify(result.message);
    if ("connected" in result.data)
      return notify("连接成功，已收到模型回复。工具调用能力需在问答中验证。");
    setList(result.data);
    if (action === "delete") {
      choose("", result.data);
      notify("已删除本机配置和密钥，已切换到临时使用。");
    } else {
      choose(result.data.defaultId ?? "", result.data);
      notify("已加密保存并设为默认，下次打开自动使用。");
    }
  }

  return {
    config,
    setConfig,
    list,
    selected,
    choose,
    name,
    setName(value: string) {
      rename(value);
      confirmDelete(false);
      notify("");
    },
    busy: !!pending,
    deleting,
    problem,
    notice: pending || notice,
    run,
    cancelDelete() {
      if (deleting) {
        confirmDelete(false);
        notify("");
      }
    },
  };
}

export function AgentProfiles({
  profiles: p,
  disabled,
}: {
  profiles: ReturnType<typeof useAgentProfiles>;
  disabled: boolean;
}) {
  const { config, setConfig, selected, list } = p;
  const parsed = agentConfig.safeParse(config);
  const custom = config.provider === "compatible";
  const endpoint =
    reasoningTransport(config) === "responses"
      ? "https://api.openai.com/v1/responses"
      : custom
        ? (config.endpoint ?? "")
        : agentEndpoint({
            provider: config.provider,
            model: "preview",
            key: "preview",
          });
  const options = reasoningChoices(config);
  const budget = reasoningBudget(config);
  const turnLimit =
    researchBudgetLimits[
      config.researchBudget === "auto"
        ? "deep"
        : (config.researchBudget ?? "legacy")
    ];
  const needsTransport = requiresExplicitOpenAITransport(config);
  const saved = list?.items.find((item) => item.id === config.profileId);
  const status = saved?.hasKey
    ? "使用已保存的密钥，输入可替换"
    : custom
      ? "本机回环服务可留空"
      : "输入 API Key";

  return (
    <fieldset disabled={disabled || p.busy} className="rl-agent-profiles">
      <header className="rl-settings-heading">
        <div>
          <h2>模型设置</h2>
        </div>
        <span className="rl-settings-chip" data-ready={parsed.success}>
          {saved ? (saved.hasKey ? "已保存密钥" : "已保存配置") : "临时配置"}
        </span>
      </header>

      <section className="rl-profile-section rl-profile-connection">
        <h3>模型连接</h3>
        <div className="rl-profile-fields">
          <label>
            服务商
            <select
              aria-label="服务商"
              value={config.provider}
              onChange={(e) =>
                setConfig({
                  ...initial,
                  provider: providers.parse(e.target.value),
                })
              }
            >
              <option value="openai">OpenAI</option>
              <option value="deepseek">DeepSeek</option>
              <option value="compatible">自定义（OpenAI 兼容）</option>
            </select>
          </label>
          <label>
            模型名
            <input
              value={config.model}
              maxLength={128}
              spellCheck={false}
              autoComplete="off"
              placeholder="输入模型 ID"
              onChange={(e) => {
                const next = { ...config, model: e.target.value };
                const choices = reasoningChoices(next);
                if (next.reasoning && !choices.includes(next.reasoning))
                  next.reasoning = undefined;
                // Preserve existing saved profiles; only recommend high on a new supported DeepSeek setup.
                if (
                  !selected &&
                  !next.reasoning &&
                  config.provider === "deepseek" &&
                  !reasoningChoices(config).length &&
                  choices.includes("high")
                )
                  next.reasoning = "high";
                setConfig(next);
              }}
            />
          </label>
        </div>
        <div className="rl-profile-key">
          <label>
            API Key
            <input
              type="password"
              maxLength={1024}
              value={config.key}
              autoComplete="off"
              spellCheck={false}
              placeholder={status}
              onChange={(e) => setConfig({ ...config, key: e.target.value })}
            />
          </label>
          <button
            type="button"
            disabled={!config.key && !saved?.hasKey}
            title="清除本次使用的密钥，已保存的配置仍保留"
            onClick={() =>
              setConfig({ ...config, profileId: undefined, key: "" })
            }
          >
            清除密钥
          </button>
        </div>
        <label>
          接口地址
          <input
            type="url"
            maxLength={512}
            value={endpoint}
            readOnly={!custom}
            placeholder="https://example.com/v1/chat/completions"
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => setConfig({ ...config, endpoint: e.target.value })}
          />
        </label>
        <div className="rl-profile-actions">
          <button
            type="button"
            disabled={!parsed.success}
            onClick={() => void p.run("test")}
          >
            测试连接
          </button>
          <button
            type="button"
            className="rl-tutor-primary"
            disabled={!list?.available || !parsed.success}
            onClick={() => void p.run("save")}
          >
            {selected ? "更新并设为默认" : "记住并设为默认"}
          </button>
        </div>
        <div
          role="status"
          className="rl-profile-status"
          data-ready={parsed.success}
        >
          {p.notice ||
            p.problem ||
            (parsed.success
              ? saved?.hasKey
                ? "当前使用已保存的密钥。"
                : "当前配置可使用，可测试连接。"
              : "请检查模型名、密钥和接口地址。")}
        </div>
        <small>测试连接可能计费；提问发送至所选接口。</small>
      </section>

      <section className="rl-profile-section rl-profile-reasoning">
        <h3>分析与预算</h3>
        <div className="rl-profile-fields">
          <label>
            推理强度
            <select
              aria-label="推理强度"
              value={config.reasoning ?? "legacy"}
              onChange={(e) =>
                setConfig({
                  ...config,
                  reasoning:
                    e.target.value === "legacy"
                      ? undefined
                      : reasoningEffort.parse(e.target.value),
                })
              }
            >
              <option value="legacy">
                {reasoningLabel({ ...config, reasoning: undefined })}
              </option>
              {options.map((value) => (
                <option key={value} value={value}>
                  {reasoningLabel({ ...config, reasoning: value })}
                  {config.provider === "compatible" ? "（明确支持时使用）" : ""}
                </option>
              ))}
            </select>
          </label>
          <label>
            研究预算
            <select
              aria-label="研究预算"
              value={config.researchBudget ?? "legacy"}
              onChange={(e) =>
                setConfig({
                  ...config,
                  researchBudget:
                    e.target.value === "legacy"
                      ? undefined
                      : researchBudgetMode.parse(e.target.value),
                })
              }
            >
              <option value="legacy">沿用旧配置</option>
              <option value="auto">自动 · 按问题分配</option>
              <option value="quick">快速 · 最多 3 次</option>
              <option value="standard">标准 · 最多 6 次</option>
              <option value="deep">深入 · 最多 12 次</option>
            </select>
          </label>
        </div>
        <div className="rl-settings-metrics">
          <span>
            <b>{budget.outputTokens.toLocaleString("en-US")}</b>
            <small>单次生成 token</small>
          </span>
          <span>
            <b>{turnLimit.requests}</b>
            <small>模型请求上限</small>
          </span>
          <span>
            <b>
              {Math.floor(Math.min(turnLimit.elapsed, budget.turnMs) / 1000)}s
            </b>
            <small>每次提问上限</small>
          </span>
        </div>
        {needsTransport && (
          <p className="rl-profile-warning">
            此模型的研究工具调用需要 Responses；请选择推理档位后再提问。
          </p>
        )}
        <p className="rl-profile-note">
          {!options.length
            ? "未确认支持可调推理，不发送额外参数。"
            : config.provider === "compatible"
              ? "仅在接口明确支持 reasoning_effort 时使用。"
              : "更高推理强度可能增加耗时与费用。"}
        </p>
        <details className="rl-profile-details">
          <summary>协议与预算详情</summary>
          <p>
            单次等待 {budget.requestMs / 1000}s；每次提问最多{" "}
            {turnLimit.semantic} 次语义工具。
          </p>
          <p>
            {config.researchBudget === "auto"
              ? "自动按问题分配轮数，可降低已选推理强度，但不会提高。"
              : "手动选择预算；最后保留一轮无工具综合回答。"}
          </p>
          <p>
            {config.provider === "openai" && config.reasoning !== undefined
              ? "使用 Responses 工具协议，不保存服务端会话。"
              : config.provider === "compatible"
                ? "仅在接口文档明确支持时选择，不检测、不自动降级。"
                : config.reasoning === undefined
                  ? "沿用旧配置，手动选择后才改变推理强度。"
                  : "高强度适合理论与复杂实验；思考 token 计入费用。"}
          </p>
        </details>
      </section>

      <section className="rl-profile-section rl-profile-saved">
        <h3>配置管理</h3>
        <div className="rl-profile-fields">
          <label>
            模型配置
            <select
              aria-label="模型配置"
              value={selected}
              onChange={(e) => p.choose(e.target.value)}
            >
              <option value="">临时使用 / 新建</option>
              {list?.items.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.id === list.defaultId ? "默认 · " : ""}
                  {item.name || item.model}
                </option>
              ))}
            </select>
          </label>
          <label>
            配置名称
            <input
              maxLength={48}
              value={p.name}
              autoComplete="off"
              placeholder="默认用模型名"
              onChange={(e) => p.setName(e.target.value)}
            />
          </label>
        </div>
        <div className="rl-profile-delete">
          <button
            type="button"
            disabled={!selected}
            data-confirm={p.deleting}
            onBlur={p.cancelDelete}
            onClick={() => void p.run("delete")}
          >
            {p.deleting ? "确认删除" : "删除配置"}
          </button>
        </div>
      </section>

      <details className="rl-profile-privacy rl-profile-details">
        <summary>数据会发送至所选模型 · 费用与隐私</summary>
        <p>
          {parsed.success && (
            <>
              请求发送至{" "}
              <strong>{new URL(agentEndpoint(parsed.data)).host}</strong>
              ，包括密钥（如有）。
            </>
          )}
          测试可能计费。
        </p>
        <p>
          {list?.available
            ? "更改仅在本页生效。记住或更新后由 Windows 为当前用户加密保存配置和密钥。"
            : "当前环境仅支持临时使用。"}
          更换服务商或地址会清除本次密钥。清除密钥不删除本机配置。对话按完整地址隔离，已提交作业继续运行。
        </p>
        {custom && (
          <p>
            请使用可信且支持工具调用的 HTTPS 地址，以 /chat/completions
            结尾，不含账号、查询参数或片段。本机回环地址可用带端口的 HTTP。
          </p>
        )}
        <p>
          查看本机数据无需密钥。提问会发送问题、最近 8
          轮对话、早期摘要、启用的偏好笔记、当前节点和工具查到的数据（含选牌、范围和策略），可能多次调用模型并产生费用。助手可在工作台切换画面。求解、Node
          Lock 或取消作业均需确认。
        </p>
      </details>
    </fieldset>
  );
}
