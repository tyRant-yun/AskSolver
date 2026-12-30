import type { HarnessNodeIdentity } from "../../contracts/research-harness.ts";
import type { ResearchOperation } from "../../contracts/research.ts";
// This is a per-question restriction on already authorized readers. It can
// neither grant research access nor turn a strategy request into a solver job.
type Rule = {
  access: "on-demand" | "existing" | "none";
  show: boolean;
  eager: boolean;
};
const ev = /\bev\b|expected value|期望值|期望收益/iu;
const eq = /\beq\b|equit(?:y|ies)|权益|胜率/iu;
const negative =
  /(?:禁止|勿|不许|不能|不想|不希望|不允许|不准|暂不|不要|不用|不需|不必|无需|(?<!分|区|识|特|判|类)别|不(?=求|算|查|读|用|看|显示|展示|列出|透露|输出|访问|使用|计算|重算|额外计算)|跳过|排除|\b(?:do not|don't|never|without|no|avoid|skip|exclude)\b)/iu;
const read =
  /读|查|访问|调用|获取|取用|使用|调取|检索|(?:别|要|禁止|不能|许|勿|想|希望|允许|准|暂不)用|用已有|\b(?:read|fetch|access|check|us(?:e|ing)|retriev|request|look up|load|consult)/iu;
const compute = /算|求值|不求(?!解)|\b(?:re)?(?:comput|calculat|evaluat)/iu;
const cache =
  /(?:只|仅).{0,6}(?:已有|缓存|已存)|(?:cached|existing).{0,24}only|only.{0,24}(?:cached|existing)/iu;
const optional =
  /必要时|有必要|需要时|如有帮助|按需|可选|if (?:useful|needed|necessary|helpful)|as needed|optional/iu;
export function valuePolicy(question: string) {
  const text = question.normalize("NFKC").replaceAll("’", "'");
  const frequencyOnly =
    /(?:只|仅)(?:想|要|需|请)?(?:回答|展示|显示|说|讲|看|给出|告诉我|给|查|比较)?(?:一下|我|出)?(?:[^,。;]{0,8}的)?(?:策略|(?:过牌|下注|加注|弃牌|跟注|行动|动作)?频率)|\b(?:just|only) (?:(?:give|show|tell|compare|report|answer) (?:me )?)?(?:the )?(?:(?:bet|call|check|raise|fold)(?:ing)? )?(?:strategy|freq(?:uenc(?:y|ies))?)\b|\b(?:strategy|freq(?:uenc(?:y|ies))?) only\b/iu.test(
      text,
    );
  const rule = (): Rule => ({
    access: "on-demand",
    show: !frequencyOnly,
    eager: !frequencyOnly,
  });
  const policy = { ev: rule(), eq: rule(), frequencyOnly };
  let previous: Rule[] = [];
  for (const part of text.split(
    /[,，。！？!?；;.\n]|(?:但是|但|而且)|\bbut\b/iu,
  )) {
    const neg = negative.exec(part);
    const restriction = neg ? part.slice(neg.index) : "";
    const phrase =
      ev.test(restriction) || eq.test(restriction) ? restriction : part;
    const scope = [
      ...(ev.test(phrase) ? [policy.ev] : []),
      ...(eq.test(phrase) ? [policy.eq] : []),
    ];
    // A separate cache-only / no-compute clause may precede the metric.
    // "EV，别重算" is scoped to EV. "只读缓存，告诉我 EV 和 EQ" restricts both.
    const gateAll = cache.test(part) || (neg && compute.test(restriction));
    const targets = scope.length
      ? scope
      : gateAll
        ? previous.length ? previous : [policy.ev,policy.eq]
        : [];
    previous = scope;
    for (const target of targets) {
      if (neg && read.test(restriction)) {
        target.access = "none";
        target.show = false;
      } else if ((neg && compute.test(restriction)) || cache.test(part)) {
        if (target.access !== "none") target.access = "existing";
      } else if (neg) target.show = false;
      if (!target.show || optional.test(part)) target.eager = false;
    }
  }
  // A prohibition on calculation does not itself request an archived value.
  for (const r of [policy.ev, policy.eq])
    if (r.access === "existing" && !cache.test(text)) r.eager = false;
  return policy;
}
export type ValuePolicy = ReturnType<typeof valuePolicy>;

// Required outputs only. This never initiates a read or grants access.
// An example hand's EQ alongside group rates is not a request for group EQ.
export function requestedGroupValues(question: string, policy: ValuePolicy) {
  const clauses = question.normalize("NFKC").split(/[,。;!?！？，；\n]/u).filter(part =>
    /组内|各组|每组|这两组|分组|各类|每类|\bgroups?\b/iu.test(part) &&
    !/举例|比如|例如|这手|单手|组合的|example|this hand|specific combo/iu.test(part));
  return {
    ev: policy.ev.eager && clauses.some(part => ev.test(part)),
    eq: policy.eq.eager && clauses.some(part => eq.test(part)),
  };
}

// Include all implicit routes. Lineage on a policy archive evaluates reached
// equity independently of EV. A stored legacy prefix loads both columns.
// An explicit request for a dealt card may refer to a later street. Only
// reuse an inspected physical decision in this turn. Never authorize implicit
// evaluation, sibling paths, alternate hands or reads from a different game.
export function requestedValueLine(
  question:string, origin:HarnessNodeIdentity | undefined, target:HarnessNodeIdentity | undefined,
  combo:string | undefined, requested:string | undefined, seat:0|1|undefined,
) {
  if(!origin || !target || !combo || !requested || origin.archiveKind!==target.archiveKind ||
     !(target.archiveKind==="legacy-valued" && ["stored-deferred","archived-ready"].includes(target.valueAvailability) ||
       target.archiveKind==="policy-lossless-1" && ["deferred","fixed-policy-ready"].includes(target.valueAvailability)) ||
     origin.studyId!==target.studyId || origin.gameId!==target.gameId || origin.contextId!==target.contextId ||
     target.kind!=="decision" || target.actor!==target.seat || target.seat!==origin.seat ||
     (seat!==undefined && target.seat!==seat) ||
     !origin.path.every((v,i)=>target.path[i]===v) || !origin.board.every((v,i)=>target.board[i]===v)) return false;
  const cards=combo.match(/../g);
  if(cards?.length!==2 || cards.some(c=>target.board.includes(c)) ||
     cards.sort().join("")!==requested.match(/../g)?.sort().join(""))return false;
  const extra=target.board.slice(origin.board.length);
  const normalized=question.replace(/([2-9TJQKA])([♠♥♦♣])\uFE0F?/gi,
    (_,r,s)=>r+"shdc"["♠♥♦♣".indexOf(s)]);
  const named=[...normalized.matchAll(/([2-9TJQKA])([cdhs])/gi)].map(m=>m[1].toUpperCase()+m[2].toLowerCase())
    .filter(c=>!cards.includes(c)&&!origin.board.includes(c));
  return extra.length>0 && JSON.stringify(named)===JSON.stringify(extra);
}

// The sole same-street extension is check -> the named opening bet -> original
// player. Both child menus are live inspections from this turn. Never treat a
// provider's physical indexes or an earlier displayed result as authorization.
export function verifiedDefense(
  origin: HarnessNodeIdentity | undefined,
  parent: HarnessNodeIdentity | undefined,
  target: HarnessNodeIdentity | undefined,
  bet: string | undefined,
) {
  if (!origin || !parent || !target || !bet ||
      origin.kind !== "decision" || origin.seat !== 0 || origin.actor !== 0 ||
      parent.actor !== 1 || parent.seat !== 1 || target.actor !== 0 || target.seat !== 0 ||
      !target.actions.includes("call") ||
      ![parent, target].every(i => i.kind === "decision" &&
        i.studyId === origin.studyId && i.contextId === origin.contextId && i.gameId === origin.gameId &&
        i.archiveKind === origin.archiveKind && i.scope === origin.scope && i.encoding === origin.encoding &&
        JSON.stringify(i.board) === JSON.stringify(origin.board) &&
        JSON.stringify(i.rootBoard) === JSON.stringify(origin.rootBoard))) return false;
  const samePath = (from: HarnessNodeIdentity, to: HarnessNodeIdentity, action: string) =>
    JSON.stringify(to.path) === JSON.stringify([...from.path, from.actions.indexOf(action)]);
  return samePath(origin, parent, "check") && samePath(parent, target, bet);
}

export function valueLane(
  name: ResearchOperation,
  input: unknown,
  policyArchive: boolean,
) {
  const q = input as {
    includeValues?: boolean;
    includeContributions?: boolean;
    panel?: string;
  };
  if (
    name === "range.equity" ||
    (name === "range.lineage" && q.includeValues && policyArchive)
  )
    return "eq";
  if (
    name === "combo.contributions" ||
    q.includeContributions ||
    (name === "view.show" && (q.panel === "ev" || q.panel === "ranges" ||
      (q.panel === "report" && !policyArchive))) ||
    (name === "chance.report" && !policyArchive)
  )
    return "report";
  if (
    q.includeValues ||
    (name === "node.compare" && q.includeValues === undefined)
  )
    return "ev";
  return;
}
export function limitsText(p: ValuePolicy) {
  const lines: string[] = [];
  for (const key of ["ev", "eq"] as const) {
    const r = p[key],
      metric = key.toUpperCase();
    if (r.access === "none") lines.push(metric + " 禁止读取、引用，含缓存。");
    else {
      if (r.access === "existing")
        lines.push(metric + " 只用已核对的现有值，禁止新计算。");
      if (!r.show) lines.push("答案中不展示 " + metric + "。");
    }
  }
  return lines.join("");
}
export const hiddenValues = (p: ValuePolicy) => !p.ev.show || !p.eq.show;
export const noValueHistory = (p: ValuePolicy) =>
  p.ev.access === "none" || p.eq.access === "none";
// A restricted strategy-only answer can still contain verified action
// responses. Only suppress the passage that names a withheld metric.
export function withheldMetric(text:string,policy:ValuePolicy) {
  return (!policy.ev.show&&/\bev\b|期望|价值|收益|盈亏|expected value/iu.test(text))||
    (!policy.eq.show&&/\beq\b|equity|权益|胜率/iu.test(text));
}
