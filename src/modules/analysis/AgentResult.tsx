import { AgentServiceNotice } from "./AgentServiceNotice";
import { aiUi } from "../../i18n/ai-messages";
import {
  validPresentation,
  type Outcome,
} from "../../../contracts/research-agent";
import { useRef } from "react";
import { AgentCopy, answerCopyText } from "./AgentCopy";
import {
  organizeComparison,
  noChart,
} from "../../../contracts/research-composition";
import {
  AgentPresentation,
  primaryPresentationIndex,
} from "./AgentPresentation";
import type { Focus } from "./research-focus";
import type { ResearchPresentation } from "../../../contracts/research-presentation";
import type { Display } from "./agent-client";
import { CoachGroupEvidence } from "./CoachGroupEvidence";
import type { CoachGroupReading } from "../../../contracts/research-coach";
import { AgentEvidence } from "./AgentEvidence";
import {
  Answer,
  answerSections,
  splitAnswerLead,
  splitAnswerForPresentation,
  splitTeachingFooter,
} from "./AgentAnswer";

// The verified ref, not the visible hand label, binds complementary views.
function combineEvidenceViews(p: ResearchPresentation): ResearchPresentation {
  const blocks: ResearchPresentation["plan"]["blocks"] = [];
  for (const block of p.plan.blocks) {
    if (block.kind === "evidence") {
      const i = blocks.findIndex(b => b.kind === "evidence" && b.ref === block.ref);
      if (i >= 0) {
        blocks[i] = { ...block, view: "full" };
        continue;
      }
    }
    blocks.push(block);
  }
  return { ...p, plan: { ...p.plan, blocks } };
}

// The local transcript can cover just one of several receipts. A mention of
// "model commentary" inside ordinary prose must not truncate the original.
export function localTranscript(answer: string) {
  if (!/^(?:Solver 核对|Solver check|本机范围预览)\r?\n/.test(answer)) return;
  const divider = /\r?\n\r?\n(?:模型讲解|Model commentary|本机阶段性说明|Partial local notes)\r?\n/.exec(answer);
  if (divider) return answer.slice(0, divider.index);
}

export function AgentResult({
  outcome,
  coachEvidence=[],
  question,
  error,
  waiting,
  focus,
  disabled,
  display,
  edit,
}: {
  outcome?: Outcome;
  coachEvidence?: CoachGroupReading[];
  question?: string;
  error?: string;
  waiting: boolean;
  focus: Focus | null;
  disabled: boolean;
  display: Display;
  edit: (text: string) => void;
}) {
  const copyRoot = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const mainEvidence = useRef<HTMLDivElement>(null);
  const rawText = outcome?.explanation ?? outcome?.answer ?? "";
  const { prose: text, footer } = splitTeachingFooter(rawText, outcome?.trace);
  const sources = footer && (
    <details className="rl-answer-support">
      <summary>{aiUi("本轮教学依据与来源")}</summary>
      <div data-copy-prose>
        <Answer text={footer} />
      </div>
    </details>
  );
  const visuals = outcome?.visuals ?? [];
  const rich =
    !error &&
    !noChart(question ?? "") &&
    outcome?.presentation &&
    outcome.trace &&
    validPresentation(outcome.presentation, outcome.trace, visuals)
      ? combineEvidenceViews(organizeComparison(
          outcome.presentation,
          outcome.trace,
          visuals,
          question ?? "",
        ))
      : undefined;
  const primary = rich ? primaryPresentationIndex(rich) : -1;
  const groupCards=noChart(question??"")?[]:coachEvidence.map(e=><CoachGroupEvidence key={e.ref.receiptSha256} evidence={e} focus={focus} display={display} disabled={disabled}/>);
  const hasVisuals = visuals.length > 0 || groupCards.length>0;
  const { lead, rest } =
    (hasVisuals || rich) && !error
      ? rich
        ? splitAnswerForPresentation(text)
        : splitAnswerLead(text)
      : { lead: "", rest: text };
  const short = !lead && text.trim().length <= 320;
  const front = lead || (short || rich ? text : "");
  const remaining = lead ? rest : short || rich ? "" : text;
  const sections = answerSections(remaining);
  const outline = sections.length > 0 && (
    <details className="rl-answer-outline">
      <summary>{aiUi("跳到讲解章节")}</summary>
      <div>
        {sections.map((section, i) => (
          <button
            type="button"
            key={i}
            onClick={() =>
              body.current
                ?.querySelectorAll<HTMLElement>("[data-answer-top-level=true]")
                [i]?.scrollIntoView({ block: "start" })
            }
          >
            {section}
          </button>
        ))}
      </div>
    </details>
  );
  const controls = { focus, disabled, display, edit };
  const evidence = visuals.map((v, i) => (
    <AgentEvidence {...controls} key={i} v={v} />
  ));
  const goToEvidence = () => {
    mainEvidence.current?.focus({ preventScroll: true });
    mainEvidence.current?.scrollIntoView({ block: "start" });
  };
  const answerBlock = (s: string, headline = false) => (
    <div className={"rl-tutor-answer" + (headline ? " rl-answer-lead" : "")}>
      {headline && (
        <div className="rl-explanation-label">{aiUi("研究解读")}</div>
      )}
      <div data-copy-prose>
        <Answer text={s} />
      </div>
    </div>
  );
  if (error || !outcome)
    return (
      <div className="rl-tutor-answer" role="status">
        {error ? (
          <AgentServiceNotice message={error} />
        ) : waiting ? (
          aiUi("等待回答")
        ) : (
          ""
        )}
        {groupCards}
      </div>
    );
  const copy = (
    <div className="rl-answer-copy-row">
      <AgentCopy label="回答" read={() => answerCopyText(copyRoot.current)} />
    </div>
  );
  if (!hasVisuals && !rich)
    return (
      <div ref={copyRoot} className="rl-agent-result">
        {copy}
        {answerBlock(text, true)}
        {sources}
      </div>
    );

  if (rich && outcome.trace) {
    const selected = new Set(rich.visuals.map((v) => v.visualIndex));
    const supports =
      rich.plan.blocks.length > (primary >= 0 ? 1 : 0) ||
      rich.knowledge.length > 0 ||
      visuals.some((_, i) => !selected.has(i));
    return (
      <div ref={copyRoot} className="rl-agent-result">
        {copy}
        {!lead && !short && primary >= 0 && (
          <div className="rl-answer-jump">
            <span>{aiUi("完整回答")}</span>
            <button type="button" onClick={goToEvidence}>
              {aiUi("查看关键证据 ↓")}
            </button>
          </div>
        )}
        {front && answerBlock(front, true)}
        {primary >= 0 && (
          <div
            ref={mainEvidence}
            tabIndex={-1}
            className="rl-answer-continuation"
          >
            <AgentPresentation
              p={rich}
              trace={outcome.trace}
              visuals={visuals}
              part="primary"
              {...controls}
            />
          </div>
        )}
        {supports && (
          <details className="rl-answer-support">
            <summary>{aiUi("更多策略图与理论依据")}</summary>
            <AgentPresentation
              p={rich}
              trace={outcome.trace}
              visuals={visuals}
              part="support"
              {...controls}
            />
          </details>
        )}
        {outline}
        {remaining.trim() && (
          <div ref={body} tabIndex={-1} className="rl-answer-continuation">
            {answerBlock(remaining, !front)}
          </div>
        )}
        {groupCards}
        {sources}
      </div>
    );
  }
  return (
    <div ref={copyRoot} className="rl-agent-result">
      {copy}
      {front && answerBlock(front, true)}
      {short && !noChart(question ?? "") && evidence.length === 1
        ? evidence
        : visuals.length>0 && (
            <details className="rl-answer-support">
              <summary>
                {aiUi("核对策略与数据")} · {evidence.length}
              </summary>
              {evidence}
            </details>
          )}
      {outline}
      {remaining.trim() && (
        <div ref={body} tabIndex={-1} className="rl-answer-continuation">
          {answerBlock(remaining, !front)}
        </div>
      )}
      {groupCards}
      {sources}
    </div>
  );
}
