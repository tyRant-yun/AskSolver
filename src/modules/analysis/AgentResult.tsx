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
import { validLesson, lessonProjection, sameLessonPosition } from "../../../contracts/research-lesson";
import { LessonPanel } from "./lesson/LessonPanel";
import type { ResearchPresentation } from "../../../contracts/research-presentation";
import type { Display } from "./agent-client";
import { CoachGroupEvidence } from "./CoachGroupEvidence";
import type { CoachCoverage } from "./coach-coverage";
import { CoachCoverageNotice } from "./CoachCoverageNotice";
import { HandEvCheck } from "./CoachContributions";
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
  coverage,
  question,
  error,
  waiting,
  focus,
  disabled,
  display,
  edit,
}: {
  outcome?: Outcome;
  coverage?: CoachCoverage;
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
  const lesson = outcome?.lesson;
  const inline = lesson && !noChart(question ?? "") && validLesson(lesson,outcome?.trace) && (
    <LessonPanel key={lesson.turn} snapshot={lessonProjection(lesson)}
      stale={!sameLessonPosition(lesson.focus,focus)}/>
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
  const notice = coverage?.visible && <CoachCoverageNotice coverage={coverage}/>;
  const groupCards = noChart(question ?? "") || !coverage ? [] : coverage.readings.map(e => (
    <CoachGroupEvidence key={e.ref.receiptSha256} evidence={e} readings={coverage.facts}
      focus={focus} display={display} disabled={disabled}/>
  ));
  const hasSheet = visuals.some(v => "contributions" in v && v.contributions);
  const proseFirst = rich || inline || groupCards.length > 0 || hasSheet;
  const hasVisuals = visuals.length > 0 || groupCards.length>0;
  const { lead, rest } =
    (hasVisuals || rich || inline) && !error
      ? proseFirst || text.trim().length <= 500
        ? splitAnswerForPresentation(text, (primary >= 0 || !!inline) && !hasSheet)
        : splitAnswerLead(text)
      : { lead: "", rest: text };
  const short = !lead && text.trim().length <= 320;
  const front = lead || (text.trim().length <= 500 || proseFirst ? text : "");
  const afterLead = coverage?.observed && !!front && front.length <= 500;
  const remaining = lead ? rest : front ? "" : text;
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
  const evCheck = hasSheet && !noChart(question ?? "") && <HandEvCheck visuals={visuals} question={question}/>;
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
        {notice}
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
  if (lesson?.layout==="guided" && inline) {
    // Keep the answer, evidence at question time, and optional live source
    // separate. Changing a chart tab must not change the user's workbench.
    const intro=splitAnswerLead(text);
    const first=lead||intro.lead||text;
    const detail=lead?rest:intro.rest;
    return (
      <div ref={copyRoot} className="rl-agent-result rl-guided-answer">
        {copy}
        {answerBlock(first, true)}
        {notice}
        {inline}
        {first!==text && detail.trim() && answerBlock(detail)}
        {(rich || hasVisuals) && (
          <details className="rl-answer-support">
            <summary>{aiUi("核对策略与数据")}</summary>
            {evCheck}
            {rich && outcome.trace ? (
              <>
                <AgentPresentation p={rich} trace={outcome.trace} visuals={visuals} part="primary" {...controls}/>
                <AgentPresentation p={rich} trace={outcome.trace} visuals={visuals} part="support" {...controls}/>
              </>
            ) : evidence}
            {groupCards}
          </details>
        )}
        {sources}
      </div>
    );
  }
  if (!hasVisuals && !rich)
    return (
      <div ref={copyRoot} className="rl-agent-result">
        {copy}
        {!afterLead && notice}
        {answerBlock(lead || text, true)}
        {afterLead && notice}
        {inline}
        {lead && rest.trim() && answerBlock(rest)}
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
        {!afterLead && notice}
        {!lead && !short && primary >= 0 && (
          <div className="rl-answer-jump">
            <span>{aiUi("完整回答")}</span>
            <button type="button" onClick={goToEvidence}>
              {aiUi("查看关键证据 ↓")}
            </button>
          </div>
        )}
        {front && answerBlock(front, true)}
        {afterLead && notice}
        {evCheck}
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
        {inline}
        {sources}
      </div>
    );
  }
  return (
    <div ref={copyRoot} className="rl-agent-result">
      {copy}
      {!afterLead && notice}
      {front && answerBlock(front, true)}
      {afterLead && notice}
      {evCheck}
      {short && !noChart(question ?? "") && evidence.length === 1 && !proseFirst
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
      {inline}
      {sources}
    </div>
  );
}
