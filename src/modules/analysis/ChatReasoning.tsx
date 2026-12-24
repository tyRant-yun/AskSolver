import { useId } from "react";
import "./chat-reasoning.css";
import type { AgentConfig } from "../../../contracts/research-agent";
import {
  reasoningChoices,
  reasoningEffort,
  reasoningLabel,
  type ReasoningEffort,
} from "../../../contracts/provider-reasoning";

export function ChatReasoning({
  config,
  override,
  change,
  ready,
  busy,
}: {
  config: AgentConfig;
  override?: ReasoningEffort;
  change: (value?: ReasoningEffort) => void;
  ready: boolean;
  busy: boolean;
}) {
  const description = useId();
  const choices = reasoningChoices(config);
  const available = ready && choices.length > 0;
  const defaultLabel =
    config.reasoning === undefined
      ? config.provider === "deepseek"
        ? "不思考"
        : "原协议"
      : reasoningLabel(config);
  const inherited = override === undefined;
  const label = inherited
    ? "使用配置默认：" + defaultLabel
    : "本会话选择：" + reasoningLabel({ ...config, reasoning: override });
  const help = !ready
    ? "请先配置可用模型。"
    : !choices.length
      ? "尚未确认此模型支持调节推理强度，保持原配置。"
      : busy
        ? "本轮正在运行，完成后可调整下一轮。"
        : label +
          "。仅当前会话与模型，本次页面会话有效；刷新恢复配置默认。" +
          (override !== undefined && override !== "default"
            ? "手动档位固定实际推理强度；自动研究预算仍可调整轮数和工具上限。"
            : inherited &&
                config.researchBudget === "auto" &&
                config.reasoning &&
                !["default", "none", "minimal"].includes(config.reasoning)
              ? "继承配置时，自动研究预算可能降低推理强度。"
              : "") +
          (config.provider === "compatible"
            ? "自定义接口须明确支持 reasoning_effort。"
            : "");
  return (
    <label
      className="rl-chat-reasoning"
      data-overridden={!inherited}
      title={help}
    >
      <span>推理</span>
      <select
        aria-label="聊天推理强度"
        aria-describedby={description}
        title={help}
        value={available ? (override ?? "inherit") : "inherit"}
        disabled={!available || busy}
        onChange={(e) =>
          change(
            e.target.value === "inherit"
              ? undefined
              : reasoningEffort.parse(e.target.value),
          )
        }
      >
        <option
          value="inherit"
          aria-label={available ? "使用配置默认：" + defaultLabel : undefined}
          title={"使用配置默认：" + defaultLabel}
        >
          {!ready
            ? "未配置"
            : !choices.length
              ? "未确认支持"
              : "默认 · " + defaultLabel}
        </option>
        {choices.map((value) => (
          <option key={value} value={value}>
            {reasoningLabel({ ...config, reasoning: value })}
          </option>
        ))}
      </select>
      <span className="rl-chat-reasoning-description" id={description}>
        {help}
      </span>
    </label>
  );
}
