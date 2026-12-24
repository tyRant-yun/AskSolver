import { useProductLocale } from "../../i18n/product-locale";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Dialog } from "../../shared/ui";
import { connectAnalysis } from "./client";
import { createViewer } from "./presentation";
import "./research-access.css";

type Grant = {
  scope: "read" | "compute" | "off";
  command: string;
  args: string[];
};
export function ResearchAccess() {
  const navigate = useNavigate();
  const en = useProductLocale().locale === "en";
  const [open, show] = useState(false),
    [grant, set] = useState<Grant>(),
    [busy, wait] = useState(false),
    [notice, say] = useState("");
  async function change(scope?: Grant["scope"]) {
    wait(true);
    say("");
    try {
      const { token } = await connectAnalysis();
      const res = await fetch("/api/research/access", {
        method: "POST",
        headers: {
          "x-riverline-session": token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ scope }),
      });
      if (!res.ok) throw Error();
      set(await res.json());
    } catch {
      set(undefined);
      say("无法更新授权，请在桌面研究工作台重试。");
    } finally {
      wait(false);
    }
  }
  const config = grant
    ? JSON.stringify(
        {
          mcpServers: {
            riverline: { command: grant.command, args: grant.args },
          },
        },
        null,
        2,
      )
    : "";
  return (
    <>
      <button
        type="button"
        onClick={() => {
          show(true);
          void change();
        }}
      >
        {en ? "External AI (MCP)" : "外部 AI 接入（MCP）"}
      </button>
      {open && (
        <Dialog title={en ? "External AI access (MCP)" : "外部 AI 接入（MCP）"} onClose={() => show(false)}>
          <section className="rl-research-access" aria-busy={busy}>
            <p>
              {en ? "Only for external clients such as Codex or Claude. Built-in AI does not need this permission. External models may receive the ranges and strategy you query." : "此授权只用于 Codex、Claude 等外部客户端。内置 AI 读取节点不需要开启；外部模型可能收到你查询的私有范围和策略。"}
            </p>
            <div role="group" aria-label="研究访问权限">
              {(["off", "read", "compute"] as const).map((scope) => (
                <button
                  key={scope}
                  type="button"
                  disabled={busy || !grant}
                  aria-pressed={grant?.scope === scope}
                  onClick={() => void change(scope)}
                >
                  {{ off: "关闭", read: "只读", compute: "读写与计算" }[scope]}
                </button>
              ))}
            </div>
            <p role="status">
              {!grant
                ? busy
                  ? "正在读取授权…"
                  : "未读取到授权。"
                : grant.scope === "off"
                  ? "外部访问已关闭。"
                  : grant.scope === "read"
                    ? "可浏览研究、预览范围、查询组合和比较节点。"
                    : "允许读取计划、预检并求解新研究、提交节点锁定、写入解库和取消作业。"}
            </p>
            <div className="rl-present-entry">
              <p>
                演示时，AI
                可以在本窗口调出研究节点。进入前请先保存正在编辑的研究。
              </p>
              <button
                type="button"
                disabled={busy || !grant || grant.scope === "off"}
                onClick={() => {
                  try {
                    createViewer();
                  } catch {
                    say("无法创建演示会话，请允许本窗口使用会话存储。");
                    return;
                  }
                  navigate("/solver/real?presentation=1", {
                    state: { presentationEntry: true },
                  });
                }}
              >
                进入 AI 演示
              </button>
            </div>
            <strong>MCP 配置</strong>
            <textarea
              spellCheck={false}
              readOnly
              rows={9}
              aria-label="MCP 配置"
              value={config}
              onFocus={(e) => e.target.select()}
            />
            <button
              type="button"
              disabled={!grant || busy}
              onClick={() =>
                void navigator.clipboard.writeText(config).then(
                  () => say("配置已复制。"),
                  () => say("请选中配置后按 Ctrl+C。"),
                )
              }
            >
              复制配置
            </button>
            <span role="status">{notice}</span>
            <p>
              将配置添加到支持 stdio
              的客户端。更改权限后请刷新工具列表。关闭授权会阻止新请求，已提交的作业继续运行。退出
              AskSolver 后授权失效。
            </p>
          </section>
        </Dialog>
      )}
    </>
  );
}
