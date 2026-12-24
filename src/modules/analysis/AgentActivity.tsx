import { useEffect, useState } from "react";
import type { ResearchActivity } from "../../../contracts/research-progress";
import { activityLabel } from "./agent-client";

export function AgentActivity({
  activity,
  startedAt,
}: {
  activity: ResearchActivity;
  startedAt: number;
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
    <div
      className="rl-agent-activity"
      data-agent-activity
      data-phase={activity.phase}
    >
      <span className="rl-agent-activity-dot" aria-hidden="true" />
      <span role="status">{activityLabel(activity)}</span>
      <time aria-label="本轮已用时间" data-elapsed-seconds={elapsed}>
        {elapsed < 60
          ? elapsed + "s"
          : Math.floor(elapsed / 60) + "m " + (elapsed % 60) + "s"}
      </time>
    </div>
  );
}
