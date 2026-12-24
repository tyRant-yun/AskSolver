import type { Outcome } from "../../../contracts/research-agent";
import type { Focus } from "./research-focus";
import type { Display } from "./agent-client";
import { AgentEvidence } from "./AgentEvidence";
import { Answer, splitAnswerLead } from "./AgentAnswer";

export function AgentResult({
  outcome,
  error,
  waiting,
  focus,
  disabled,
  display,
  edit,
}: {
  outcome?: Outcome;
  error?: string;
  waiting: boolean;
  focus: Focus | null;
  disabled: boolean;
  display: Display;
  edit: (text: string) => void;
}) {
  const text = outcome?.explanation ?? outcome?.answer ?? "";
  const { lead, rest } =
    outcome?.visuals?.length && !error
      ? splitAnswerLead(text)
      : { lead: "", rest: text };
  return (
    <>
      {lead && (
        <div className="rl-tutor-answer rl-answer-lead">
          <div className="rl-explanation-label">研究解读</div>
          <Answer text={lead} />
        </div>
      )}
      {outcome?.visuals?.map((v, i) => (
        <AgentEvidence
          key={i}
          v={v}
          focus={focus}
          disabled={disabled}
          display={display}
          edit={edit}
        />
      ))}
      <div className="rl-tutor-answer" role="status">
        {outcome?.answer && !error && !lead && (
          <div className="rl-explanation-label">研究解读</div>
        )}
        {error ||
          (outcome?.answer && <Answer text={rest} />) ||
          (waiting ? "等待回答" : "")}
      </div>
    </>
  );
}
