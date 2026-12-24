import { uiReasoningLabel as reasoningLabel } from "./ui-reasoning-label";
import { aiUi } from "../../i18n/ai-messages";
import { useId } from "react";
import "./chat-reasoning.css";
import type { AgentConfig } from "../../../contracts/research-agent";
import {
  reasoningChoices,
  reasoningEffort,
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
        ? aiUi("不思考")
        : aiUi("原协议")
      : reasoningLabel(config);
  const inherited = override === undefined;
  const label = inherited
    ? aiUi("使用配置默认：") + defaultLabel
    : aiUi("本会话选择：") + reasoningLabel({ ...config, reasoning: override });
  const help = !ready
    ? aiUi("请先配置可用模型。")
    : !choices.length
      ? aiUi("尚未确认此模型支持调节推理强度，保持原配置。")
      : busy
        ? aiUi("本轮正在运行，完成后可调整下一轮。")
        : label +
          aiUi("。仅当前会话与模型，本次页面会话有效；刷新恢复配置默认。") +
          (override !== undefined && override !== "default"
            ? aiUi(
                "手动档位固定实际推理强度；自动研究预算仍可调整轮数和工具上限。",
              )
            : inherited &&
                config.researchBudget === "auto" &&
                config.reasoning &&
                !["default", "none", "minimal"].includes(config.reasoning)
              ? aiUi("继承配置时，自动研究预算可能降低推理强度。")
              : "") +
          (config.provider === "compatible"
            ? aiUi("自定义接口须明确支持 reasoning_effort。")
            : "");
  return (
    <label
      className="rl-chat-reasoning"
      data-overridden={!inherited}
      title={help}
    >
      <span>{aiUi("推理")}</span>
      <select
        aria-label={aiUi("聊天推理强度")}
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
          aria-label={
            available ? aiUi("使用配置默认：") + defaultLabel : undefined
          }
          title={aiUi("使用配置默认：") + defaultLabel}
        >
          {!ready
            ? aiUi("未配置")
            : !choices.length
              ? aiUi("未确认支持")
              : aiUi("默认 ·") + " " + defaultLabel}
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
