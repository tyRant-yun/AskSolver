import { aiUi } from "../../i18n/ai-messages";
import { useEffect, useState } from "react";
import type { ResearchActivity } from "../../../contracts/research-progress";
import { activityLabel } from "./agent-client";

export function AgentActivity({
  activity,
  startedAt,
  draft,
}: {
  activity: ResearchActivity;
  startedAt: number;
  draft?: string;
}) {
  const seconds = () =>
    Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
  const [elapsed, setElapsed] = useState(seconds);
  useEffect(() => {
    const timer = window.setInterval(
      () =>
        setElapsed(Math.max(0, Math.floor((Date.now() - startedAt) / 1000))),
      500,
    );
    return () => window.clearInterval(timer);
  }, [startedAt]);
  return (
    <div>
      <div
        className="rl-agent-activity"
        data-agent-activity
        data-phase={activity.phase}
      >
        <span className="rl-agent-activity-dot" aria-hidden="true" />
        <span role="status">{activityLabel(activity)}</span>
        <time aria-label={aiUi("本轮已用时间")} data-elapsed-seconds={elapsed}>
          {elapsed < 60
            ? elapsed + "s"
            : Math.floor(elapsed / 60) + "m " + (elapsed % 60) + "s"}
        </time>
      </div>
      {draft && (
        <div className="rl-agent-draft" data-agent-draft>
          <small>{aiUi("生成中的回答草稿 · 尚未核对")}</small>
          <p>{draft}</p>
        </div>
      )}
    </div>
  );
}
