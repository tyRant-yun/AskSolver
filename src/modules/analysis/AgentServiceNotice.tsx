import { useProductLocale } from "../../i18n/product-locale";

// Only local service diagnostics are labels. Model replies, user notes, and
// tool data must never be translated by matching their contents.
const serviceMessages = {
  "当前系统仅支持临时使用，无法保存或读取 Windows 密钥。":
    "Use a temporary profile on this system. Windows credential storage is unavailable.",
  "请检查模型名、API Key 和完整接口地址。":
    "Check the model ID, API key, and full endpoint URL.",
  "配置已更改或不存在，请重新加载模型设置。":
    "The profile changed or no longer exists. Reload model settings.",
  "保存的密钥仅可用于原服务商和完整接口地址。":
    "A saved key can only be used with the original provider and full endpoint URL.",
  "模型服务已限流，请稍后再试。未自动重试。":
    "The provider rate limit was reached. Try again later. No automatic retry.",
  "连接测试失败，请检查模型、密钥、服务地址和网络。":
    "Connection test failed. Check the model ID, key, endpoint, and network.",
  "本机配置无法解锁或已损坏。原文件已保留，可临时使用。":
    "The local profile could not be unlocked or is damaged. The original is intact; use a temporary profile.",
  "本机配置未更新，请检查 Windows 数据保护服务和目录权限。":
    "The local profile was not updated. Check Windows data protection and directory permissions.",
  "配置名称、模型和接口地址不能包含密钥。":
    "Do not put an API key in the profile name, model ID, or endpoint.",
  "最多保存 32 份配置，请先删除不用的配置。":
    "Up to 32 profiles can be saved. Remove an unused profile first.",
  "会话格式或长度不符，请检查记录。":
    "The chat record has an invalid format or length.",
  "无效的模型服务地址。": "Invalid model endpoint URL.",
  "本机会话记录无法校验，已保留原文件。请检查备份或使用临时会话。":
    "Local chat history failed verification. The original file is intact. Check your backup or use a temporary chat.",
  "另一个窗口更新了会话，请重新加载后再保存。":
    "Another window updated this chat. Reload before saving.",
  "会话 ID 重复。": "Duplicate conversation ID.",
  "本机会话已达 12 MiB，请清理不再需要的会话。":
    "Local chats reached the 12 MiB limit. Remove chats you no longer need.",
  "本机会话未保存，请检查磁盘和目录权限。":
    "Local chats were not saved. Check disk space and directory permissions.",
  "已连接本机 Agent 接口，仅共享当前研究选择。":
    "Connected to the local agent interface. Only the current study selection is shared.",
  "共享失败，请检查桌面连接和 AI 接入权限。":
    "Sharing failed. Check the desktop connection and external AI permissions.",
  "已停止共享。": "Sharing stopped.",
  "正在连接…": "Connecting…",
} as const;

export function AgentServiceNotice({ message }: { message: string }) {
  const { locale } = useProductLocale();
  if (locale !== "en" || !/[\u3400-\u9fff]/u.test(message))
    return <>{message}</>;
  const known = Object.hasOwn(serviceMessages, message)
    ? serviceMessages[message as keyof typeof serviceMessages]
    : undefined;
  return (
    <>
      <span>
        {known ??
          "The service returned a diagnostic. See the original message for details."}
      </span>
      <details>
        <summary>Original service message</summary>
        <code>{message}</code>
      </details>
    </>
  );
}
