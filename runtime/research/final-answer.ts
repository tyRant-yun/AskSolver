import {
  extractPresentation,
  removeModelCitationLabels,
} from "./agent-presentation.ts";

// Tool-call-associated assistant prose is needed by some provider protocols,
// but is never sent to the user. A terminal message must stand on its own.
export const standaloneAnswerInstruction =
  "最终回答必须独立完整：工具调用同一消息中的正文不会显示给用户。查证后，请在最后一条不调用工具的回答中直接回答本次问题，给出必要的结论和限制，数字可由本轮用户确实能看到的核对栏支持，但不能依赖未显示的模型正文。不要用‘上面已经回答’、工具回执编号或展示状态代替答案。";

// Reject only mechanically identifiable non-answers. This is not a general
// semantic quality score; a substantive but incorrect answer still needs review.
export function hasVisibleAnswer(text: string | null | undefined): boolean {
  const answer = removeModelCitationLabels(
    extractPresentation(text ?? "").answer,
  );
  if (!answer) return false;
  const meta = (sentence: string) => {
    const plain = sentence.replace(/^[#>*\s]+|[*\s]+$/g, "").trim();
    return (
      !plain ||
      /^(?:上面|上述|前面|前文|此前|之前)(?:的)?(?:已经|已|都|均)?(?:完整|详细|全部|充分)?(?:回答|说明|解释|给出)(?:了|过)?(?:本题|问题|答案|结论)?$/u.test(
        plain,
      ) ||
      /^(?:as (?:stated|answered|explained) above|see (?:the )?(?:previous|above) (?:answer|response)|already answered(?: above)?)$/i.test(
        plain,
      ) ||
      /^(?:补充说明[:：]\s*)?(?:本轮证据回执|本轮工具回执)[（(](?:`?ref e\d+`?)[^。！？\n]*[）)](?:已直接携带|包含)该根节点的全部核验值[^。！？\n]*$/u.test(
        plain,
      ) ||
      /^(?:(?:刚才的)?展示调用|工具调用)(?:失败|未完成|未执行|已完成|成功)(?:[（(]`?[A-Z_]+`?[^）)]*[）)])?(?:[，,][^。！？\n]*)?$/u.test(
        plain,
      ) ||
      /^(?:可复查路径|可核查路径)[:：]\s*`?studyId=[^。！？\n]*$/u.test(
        plain,
      ) ||
      /^(?:error[:：]\s*)?`?[A-Z]+_[A-Z_]{1,46}`?$/.test(plain)
    );
  };
  return answer
    .split(/[。！？\n]+|(?<!\d)\.(?=\s|$)/u)
    .some((sentence) => !meta(sentence.trim()));
}

// Preserve an explicit notice even when evidence headings or teaching-reference
// suffixes compete for the existing notebook's public text capacity. This is
// a local character bound, unrelated to the provider's generated-token budget.
export const publicAnswerChars=16000;
export function boundPublicAnswer(text:string, english=false, suffix="") {
  if(text.length+suffix.length<=publicAnswerChars)return {text:text+suffix,truncated:false};
  const notice=english?"\n\n[Local display limit reached; the remaining model text was not retained.]":"\n\n[本机文字显示上限已到；未保留剩余模型正文。]";
  const prefix=(value:string,max:number)=>{let end=Math.max(0,Math.min(max,value.length));const last=value.charCodeAt(end-1);if(last>=0xd800&&last<=0xdbff)end--;return value.slice(0,end);};
  const tail=prefix(suffix,publicAnswerChars-notice.length);
  return {text:prefix(text,publicAnswerChars-notice.length-tail.length)+notice+tail,truncated:true};
}
