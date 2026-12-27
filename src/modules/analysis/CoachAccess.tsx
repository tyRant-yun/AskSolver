import { useProductLocale } from "../../i18n/product-locale";
import type { ResearchGrant } from "../../../contracts/research-grant";
import "./coach-access.css";

export function CoachAccess({
  grant,
  remember,
  canSave,
  busy,
  update,
  close,
}: {
  grant: ResearchGrant;
  remember: boolean;
  canSave: boolean;
  busy: boolean;
  update: (next: ResearchGrant, keep: boolean) => void;
  close: () => void;
}) {
  const en = useProductLocale().locale === "en",
    t = (a: string, b: string) => (en ? b : a);
  return (
    <section data-coach-access aria-label={t("教练权限", "Coach access")}>
      <div className="rl-tutor-row">
        <strong>{t("模型可读取的内容", "Model access")}</strong>
        <button type="button" onClick={close}>
          {t("完成", "Done")}
        </button>
      </div>
      <div
        className="rl-access-choices"
        role="group"
        aria-label={t("读取范围", "Read scope")}
      >
        {(["dialogue", "current", "library"] as const).map((r, i) => (
          <button
            type="button"
            key={r}
            data-allow={r}
            disabled={busy}
            aria-pressed={grant.read === r}
            onClick={() =>
              update(
                { read: r, plans: r !== "dialogue" && grant.plans },
                remember,
              )
            }
          >
            {
              [
                t("普通对话", "Chat only"),
                t("当前研究", "This study"),
                t("研究库", "Library"),
              ][i]
            }
          </button>
        ))}
      </div>
      <p>
        {grant.read === "dialogue"
          ? t(
              "可用本机教学资料。不会读取当前节点或其他研究。",
              "May use local lessons. No study access.",
            )
          : grant.read === "current"
            ? t(
                "包含当前档案的节点与策略。切换研究后不发送上一档的问答。",
                "Reads this study and its strategy. Other studies’ history stays local.",
              )
            : t(
                "允许查看其他档案、作业和旧问题，用于跨档对照。",
                "Allows other studies, job lists and earlier questions for comparisons.",
              )}
      </p>
      <label>
        <input
          type="checkbox"
          data-grant-plan
          checked={grant.plans}
          disabled={busy || grant.read === "dialogue"}
          onChange={(e) =>
            update({ ...grant, plans: e.target.checked }, remember)
          }
        />
        {t(
          "允许提出计算方案，启动或取消仍需手动确认",
          "Allow previews. Starting or cancelling a job still requires confirmation.",
        )}
      </label>
      <label>
        <input
          type="checkbox"
          checked={remember}
          disabled={busy || !canSave}
          data-grant-remember
          onChange={(e) => update(grant, e.target.checked)}
        />
        {t("为此接口记住选择", "Remember for this endpoint")}
      </label>
      <small>
        {t(
          "改权限会停止本轮，撤回本会话的待确认方案与续问。",
          "Changing access stops this turn and discards pending previews and retries in this chat.",
        )}{" "}
        {t(
          "手动附上的牌、材料及启用的偏好按发送提示处理。外部共享由单独开关控制。",
          "Explicit attachments and enabled preferences follow send settings. External sharing is separate.",
        )}
      </small>
    </section>
  );
}
