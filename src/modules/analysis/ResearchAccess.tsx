import { aiUi } from "../../i18n/ai-messages";
import { useProductLocale } from "../../i18n/product-locale";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { DialogPage } from "../../shared/DialogPage";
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
  const { t } = useProductLocale();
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
      say(aiUi("无法更新授权，请在桌面研究工作台重试。"));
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
        {aiUi("外部 AI 接入（MCP）")}
      </button>
      {open && (
        <DialogPage className="rl-access-page" title={aiUi("外部 AI 接入（MCP）")} onBack={() => show(false)}>
          <header>
            <h2>{aiUi("外部 AI 接入（MCP）")}</h2>
            <button type="button" onClick={() => show(false)}>{t("backLibrary")}</button>
          </header>
          <section className="rl-research-access" aria-busy={busy}>
            <p>
              {aiUi(
                "此授权只用于 Codex、Claude 等外部客户端。内置 AI 读取节点不需要开启；外部模型可能收到你查询的私有范围和策略。",
              )}
            </p>
            <div role="group" aria-label={aiUi("研究访问权限")}>
              {(["off", "read", "compute"] as const).map((scope) => (
                <button
                  key={scope}
                  type="button"
                  disabled={busy || !grant}
                  aria-pressed={grant?.scope === scope}
                  onClick={() => void change(scope)}
                >
                  {
                    {
                      off: aiUi("关闭"),
                      read: aiUi("只读"),
                      compute: aiUi("读写与计算"),
                    }[scope]
                  }
                </button>
              ))}
            </div>
            <p role="status">
              {!grant
                ? busy
                  ? aiUi("正在读取授权…")
                  : aiUi("未读取到授权。")
                : grant.scope === "off"
                  ? aiUi("外部访问已关闭。")
                  : grant.scope === "read"
                    ? aiUi("可浏览研究、预览范围、查询组合和比较节点。")
                    : aiUi(
                        "允许读取计划、预检并求解新研究、提交节点锁定、写入解库和取消作业。",
                      )}
            </p>
            <div className="rl-present-entry">
              <p>
                {aiUi(
                  "演示时，AI 可以在本窗口调出研究节点。进入前请先保存正在编辑的研究。",
                )}
              </p>
              <button
                type="button"
                disabled={busy || !grant || grant.scope === "off"}
                onClick={() => {
                  try {
                    createViewer();
                  } catch {
                    say(aiUi("无法创建演示会话，请允许本窗口使用会话存储。"));
                    return;
                  }
                  navigate("/solver/real?presentation=1", {
                    state: { presentationEntry: true },
                  });
                }}
              >
                {aiUi("进入 AI 演示")}
              </button>
            </div>
            <strong>{aiUi("MCP 配置")}</strong>
            <textarea
              spellCheck={false}
              readOnly
              rows={9}
              aria-label={aiUi("MCP 配置")}
              value={config}
              onFocus={(e) => e.target.select()}
            />
            <button
              type="button"
              disabled={!grant || busy}
              onClick={() =>
                void navigator.clipboard.writeText(config).then(
                  () => say(aiUi("配置已复制。")),
                  () => say(aiUi("请选中配置后按 Ctrl+C。")),
                )
              }
            >
              {aiUi("复制配置")}
            </button>
            <span role="status">{notice}</span>
            <p>
              {aiUi(
                "将配置添加到支持 stdio 的客户端。更改权限后请刷新工具列表。关闭授权会阻止新请求，已提交的作业继续运行。退出 AskSolver 后授权失效。",
              )}
            </p>
          </section>
        </DialogPage>
      )}
    </>
  );
}
