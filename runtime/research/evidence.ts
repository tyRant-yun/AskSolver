import { rangeAnalyzeQuery,rangeAnalyzeResult,rangeContrastQuery,rangeContrastResult } from "../../contracts/research-matrix.ts";
import { matrixQuerySha } from "./range-matrix.ts";
import { lineageQuery, lineageResult } from "../../contracts/research-lineage.ts";
import {equityQuery,equityResult} from "../../contracts/research-numeric.ts";
import {actionResponseQuery,actionResponseResult} from "../../contracts/research-action-response.ts";
import { z } from "zod";
import {
  knowledgeReference,
  knowledgeMatches,
} from "../../contracts/research-knowledge.ts";
import { hash } from "../store.ts";
import {
  evidenceRef,
  type EvidenceRef,
  type ResearchTrace,
} from "../../contracts/research-agent.ts";
import type {
  ResearchOperation,
  ResearchReply,
} from "../../contracts/research.ts";
import { problem } from "./observe.ts";
import {contributionSheet,matchesSheet} from "../../contracts/research-contributions.ts";

const object = z.record(z.string(), z.unknown());
const readObject = (value: unknown) => object.safeParse(value).data ?? {};
const pair = (s?: string) => s?.match(/../g)?.sort().join("");
function ref(value: unknown): EvidenceRef {
  const r = readObject(value);
  const result = evidenceRef.safeParse({
    studyId: r.studyId,
    path: r.path,
    seat: r.seat,
    combo: r.combo,
  });
  if (!result.success)
    throw problem("EVIDENCE_MISMATCH", "研究回执缺少节点身份");
  return result.data;
}
function expect(actual: EvidenceRef, requested: EvidenceRef) {
  if (
    actual.studyId !== requested.studyId ||
    JSON.stringify(actual.path) !== JSON.stringify(requested.path) ||
    (requested.seat !== undefined && actual.seat !== requested.seat) ||
    (requested.combo && pair(actual.combo) !== pair(requested.combo))
  )
    throw problem("EVIDENCE_MISMATCH", "研究回执与请求身份不符");
}

// Derive references from the actual response, not from the model's arguments.
// This also guards external CLI/MCP clients at the shared service boundary.
export function bindEvidence(
  operation: ResearchOperation,
  input: unknown,
  data: unknown,
): EvidenceRef[] {
  const r = readObject(data),
    q = readObject(input);
  const node = readObject(r.node);
  switch (operation) {
    case "node.inspect":
    case "node.locate": {
      const a = ref(r.evidence);
      expect(a, ref(q));
      if (operation === "node.inspect")
        expect(ref(r), { studyId: a.studyId, path: a.path });
      return [a];
    }
    case "chance.report":
    case "range.report":
    case "combo.inspect":
    case "combo.contributions": {
      const a = ref({
        ...readObject(node.evidence),
        seat: r.seat,
        combo: r.combo,
      });
      expect(a, ref(q));
      expect(ref(node), { studyId: a.studyId, path: a.path });
      if(operation==="combo.contributions"||operation==="range.report"&&(q.includeContributions===true||r.contributions!==undefined)){
        const sheet=contributionSheet.safeParse(operation==="combo.contributions"?r.result:r.contributions).data;
        if(!sheet||a.seat===undefined||node.actor!==a.seat||!Array.isArray(node.board)||
           !matchesSheet(sheet,{...a,seat:a.seat},node.board)||JSON.stringify(sheet.actions)!==JSON.stringify(node.actions)||
           (operation==="combo.contributions"&&(!sheet.combo||typeof r.jointMass!=="number"||!(r.jointMass>0)||
             JSON.stringify(sheet.weights)!==JSON.stringify(r.strategy)))||
           (operation==="range.report"&&(q.includeContributions!==true||sheet.combo!==null||JSON.stringify(sheet.weights)!==JSON.stringify(node.frequencies))))
          throw problem("EVIDENCE_MISMATCH","Contribution receipt or scope mismatch");
      }
      if (
        operation === "range.report" &&
        q.hand !== undefined &&
        readObject(r.handCardFacts).hand !== q.hand
      )
        throw problem("EVIDENCE_MISMATCH", "Hand class evidence mismatch");
      return [a];
    }
    case "range.analyze":
    case "range.contrast": {
      const parsedInput=operation==="range.analyze"?rangeAnalyzeQuery.safeParse(input):rangeContrastQuery.safeParse(input);
      const parsedResult=operation==="range.analyze"?rangeAnalyzeResult.safeParse(data):rangeContrastResult.safeParse(data);
      if(!parsedInput.success||!parsedResult.success)throw problem("EVIDENCE_MISMATCH","Invalid matrix evidence schema");
      const request=parsedInput.data, result=parsedResult.data, proof=result.proof;
      const actual=ref(proof.identity);expect(actual,ref(request));
      if(proof.querySha256!==matrixQuerySha(request)||proof.identity.archiveKind!=="legacy-valued"&&(request.includeValues===true?proof.identity.valueAvailability!=="fixed-policy-ready":proof.identity.valueAvailability!=="deferred")||request.includeValues===true&&proof.identity.valueAvailability==="stored-deferred")
        throw problem("EVIDENCE_MISMATCH","Range evidence query or value capability mismatch");
      const requestedGroups="groups" in request?request.groups:[request.left,request.right];
      const returnedGroups="groups" in result?result.groups:[result.left,result.right];
      if(requestedGroups.length!==returnedGroups.length||requestedGroups.some((g,i)=>g.id!==returnedGroups[i].id||JSON.stringify(g.filter)!==JSON.stringify(returnedGroups[i].filter)))
        throw problem("EVIDENCE_MISMATCH","Range group filters mismatch");
      if("match" in request&&(!("match" in result)||request.match!==result.match||request.matchedWeight!==result.matchedWeight))
        throw problem("EVIDENCE_MISMATCH","Range contrast matching mismatch");
      return [actual];
    }
    case "action.response": {
      const q=actionResponseQuery.parse(input),r=actionResponseResult.parse(data);
      if(JSON.stringify(r.query)!==JSON.stringify(q))throw problem("EVIDENCE_MISMATCH","Action response query mismatch");
      const parent=ref(r.parent),child=ref(r.child);expect(parent,ref(q));
      expect(child,{studyId:q.studyId,path:[...q.path,r.actionIndex],seat:1-q.seat as 0|1});
      return [parent,child];
    }
    case "range.equity": {
      const q=equityQuery.parse(input),r=equityResult.parse(data);
      if(JSON.stringify(q)!==JSON.stringify(r.query))throw problem("EVIDENCE_MISMATCH","Equity query mismatch");
      const actual=ref(r.identity);expect(actual,ref(q));return [actual];
    }
    case "range.lineage": {
      const t = lineageResult.parse(data), request = lineageQuery.parse(input);
      if (
        JSON.stringify(t.target) !== JSON.stringify(request.target) ||
        !!t.includeValues !== !!request.includeValues ||
        !!t.includeActionReach !== !!request.includeActionReach ||
        !!t.actionLine !== !!request.includeActionReach ||
        (request.includeValues===true && t.status==="complete" &&
          t.harnessIdentity?.archiveKind==="legacy-valued" &&
          t.harnessIdentity.valueAvailability!=="archived-ready") ||
        t.steps.some((step, i) => JSON.stringify(step.path) !== JSON.stringify(request.path.slice(0, i))||step.equityEvaluation&&step.equityEvaluation.archiveSha256!==request.studyId) ||
        (t.harnessIdentity?.archiveKind==="policy-lossless-1"&&request.includeValues===true&&t.steps.some(step=>step.rangeEquity!=null&&!step.equityEvaluation)) ||
        (t.status === "complete" && (t.stop !== null || t.steps.length !== request.path.length + 1)) ||
        (t.status === "partial" && (t.stop === null || t.steps.length > request.path.length))
      )
        throw problem("EVIDENCE_MISMATCH", "范围追溯身份不符");
      if(t.harnessIdentity&&(t.status!=="complete"||t.harnessIdentity.studyId!==request.studyId||t.harnessIdentity.gameId!==t.gameId||t.harnessIdentity.seat!==request.seat||JSON.stringify(t.harnessIdentity.path)!==JSON.stringify(request.path)||JSON.stringify(t.harnessIdentity.board)!==JSON.stringify(t.steps.at(-1)?.board)))throw problem("EVIDENCE_MISMATCH","Lineage harness identity mismatch");
      const a = ref({ ...t, combo: t.target.kind === "combo" ? t.target.combo : undefined });
      expect(a, ref(request));
      return t.status === "partial" ? [{ ...a, path: t.steps.at(-1)!.path }] : [a];
    }
    case "node.compare": {
      const a = ref(readObject(r.before).evidence);
      const b = ref(readObject(r.after).evidence);
      expect(a, ref(q));
      expect(b, ref({ studyId: q.otherStudyId, path: q.otherPath }));
      expect(ref(r.before), { studyId: a.studyId, path: a.path });
      expect(ref(r.after), { studyId: b.studyId, path: b.path });
      if (q.requireRelation === "direct-derivation") {
        const source = readObject(readObject(r.after).source);
        if (r.relation !== "direct-derivation" || a.studyId === b.studyId ||
            source.referenceStudyId !== a.studyId || !Array.isArray(source.referenceRoot) ||
            JSON.stringify([...source.referenceRoot, ...b.path]) !== JSON.stringify(a.path))
          throw problem("EVIDENCE_MISMATCH", "比较回执与原档派生关系不符");
      }
      return [a, b];
    }
    case "view.current": {
      const focus = ref(r.focus);
      expect(ref(node), { studyId: focus.studyId, path: focus.path });
      const basis = ref(node.evidence);
      if (focus.combo)
        expect(basis, {
          studyId: focus.studyId,
          path: focus.path,
          seat: focus.seat,
        });
      const facts = readObject(r.facts);
      const combo = readObject(facts.combo).combo;
      const actual = ref({
        ...readObject(node.evidence),
        seat: focus.seat,
        combo,
      });
      expect(actual, focus);
      return [actual];
    }
    case "view.show": {
      const a = ref(r.evidence);
      expect(a, ref(q));
      if (readObject(r.evidence).hand !== q.hand || (q.hand && a.combo))
        throw problem("EVIDENCE_MISMATCH", "展示回执与请求的手牌类别不符");
      return [a];
    }
    case "theory.lookup": {
      const item = knowledgeReference.safeParse(data);
      if (
        !item.success ||
        item.data.id !== q.topic ||
        item.data.topic !== q.topic
      )
        throw problem("EVIDENCE_MISMATCH", "教学回执与指定主题不符");
      return [];
    }
    case "theory.search": {
      const found = knowledgeMatches.safeParse(data);
      const target = readObject(q.reference);
      if (
        !found.success ||
        (found.data.status === "found") !== found.data.results.length > 0 ||
        found.data.results.length >
          (typeof q.limit === "number" ? q.limit : 6) ||
        (q.topic &&
          found.data.results.some((item) => item.topic !== q.topic)) ||
        (q.chapter &&
          found.data.results.some(
            (item) => item.details?.chapter !== q.chapter,
          )) ||
        (q.reference &&
          (found.data.catalogVersion !== target.catalogVersion ||
            found.data.results.length > 1 ||
            found.data.results.some(
              (item) =>
                item.id !== target.id ||
                item.catalogVersion !== target.catalogVersion ||
                (target.entrySha256 && item.entrySha256 !== target.entrySha256),
            )))
      )
        throw problem("EVIDENCE_MISMATCH", "教学检索回执与查询参数不符");
      return [];
    }
    case "job.get":
      if (r.jobId !== q.jobId)
        throw problem("EVIDENCE_MISMATCH", "作业回执与请求编号不符");
      return [];
    default:
      return [];
  }
}

export function evidenceTrace(turn: string, clock = Date.now) {
  const events: ResearchTrace["events"] = [];
  function record(
    operation: ResearchOperation | "line.read" | "tool.unknown",
    started: number,
    reply: ResearchReply,
    refs: EvidenceRef[],
    revision?: string,
  ) {
    if (events.length >= 32) return false;
    const id =
      reply.ok && operation === "job.get"
        ? z.uuid().safeParse(readObject(reply.data).jobId).data
        : undefined;
    const knowledge =
      reply.ok && operation === "theory.lookup"
        ? knowledgeReference.safeParse(reply.data).data
        : undefined;
    const matches =
      reply.ok && operation === "theory.search"
        ? knowledgeMatches.safeParse(reply.data).data?.results
        : undefined;
    const knowledgeRefs = (knowledge ? [knowledge] : matches)?.map((item) => ({
      id: item.id,
      catalogVersion: item.catalogVersion,
      sourceVersion: item.source.version,
      ...(item.entrySha256 ? { entrySha256: item.entrySha256 } : {}),
    }));
    events.push({
      seq: events.length + 1,
      operation,
      status: reply.ok
        ? "ok"
        : reply.code === "INFORMATION_RESTRICTED"
          ? "denied"
          : "error",
      ...(!reply.ok
        ? {
            code: /^[A-Z_]{1,48}$/.test(reply.code)
              ? reply.code
              : "RESEARCH_FAILED",
          }
        : {}),
      durationMs: Math.max(0, Math.trunc(clock() - started)),
      references: refs,
      ...(knowledgeRefs ? { knowledgeRefs } : {}),
      ...(revision ? { revision } : {}),
      ...(id ? { jobId: id } : {}),
      ...(reply.ok ? { receiptSha256: hash(reply.data) } : {}),
    });
    return true;
  }
  return {
    record,
    snapshot: (): ResearchTrace => ({ version: 1, turn, events: [...events] }),
  };
}
