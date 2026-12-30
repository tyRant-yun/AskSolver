import { attachedSource } from "../../src/modules/analysis/coach-source.ts";
import {equityResult} from "../../contracts/research-numeric.ts";
import { randomUUID } from "node:crypto";
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import {
  agentConfig,
  agentEndpoint,
  askAgent,
  cardSelection,
} from "../../contracts/research-agent.ts";
import {
  operations,
  researchFocus,
  type ResearchOperation,
  type ResearchReply,
} from "../../contracts/research.ts";
import {
  answerCoverage,
  harnessFailure,
  harnessNodeIdentity,
  harnessVersion,
  publicEvidenceRef,
  turnAttempt,
  turnCheckpoint,
  type HarnessNodeIdentity,
  type TurnAttempt,
} from "../../contracts/research-harness.ts";
import type { TurnBudgetReceipt } from "../../contracts/research-budget.ts";
import { hash } from "../store.ts";
import { canonicalMatrixQuery, matrixQuerySha } from "./range-matrix.ts";
import type {
  RangeAnalyzeQuery,
  RangeContrastQuery,
} from "../../contracts/research-matrix.ts";

type Question = z.infer<typeof askAgent>;
type Failure = z.infer<typeof harnessFailure>;
type PublicRef = z.infer<typeof publicEvidenceRef>;
const ttl = 24 * 60 * 60 * 1000;
const maxFiles = 24,
  maxBytes = 256 * 1024;
const safeCodes = /^[A-Z_]{1,48}$/;
const operationsWithReplay = [
  "node.inspect",
  "combo.inspect",
  "range.report",
  "range.analyze",
  "range.contrast",
] as const;
const replayName = z.enum(operationsWithReplay);
const replayEntry = z.strictObject({
  operation: replayName,
  input: z.unknown(),
  querySha256: z.string().regex(/^[a-f0-9]{64}$/),
});
type ReplayEntry = z.infer<typeof replayEntry>;
const focusFields = z.strictObject({
  focus: researchFocus.nullable(),
  selection: cardSelection.optional(),
  fixedReasoning: z.literal(true).optional(),
});
const recordSchema = z.strictObject({
  checkpoint: turnCheckpoint,
  focus: focusFields,
  resolvedScopeSha256: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .nullable(),
  replay: replayEntry.array().max(32),
});
type RecordBody = z.infer<typeof recordSchema>;
const fileSchema = z.strictObject({
  version: z.literal(harnessVersion),
  body: recordSchema,
  digest: z.string().regex(/^[a-f0-9]{64}$/),
});
export const startTurn = z.strictObject({
  action: z.literal("start-turn"),
  attachment: attachedSource.optional(),
  conversation: z.uuid(),
  request: askAgent,
});
export const continueTurn = z.strictObject({
  action: z.literal("continue-turn"),
  conversation: z.uuid(),
  parentAttempt: z.uuid(),
  request: askAgent,
});
export const recoverableTurns = z.strictObject({
  action: z.literal("recoverable-turns"),
  conversation: z.uuid(),
  config: agentConfig,
});
export const recoverableConversations = z.strictObject({
  action: z.literal("recoverable-conversations"),
  config: agentConfig,
});
export const cancelTurn = z.strictObject({
  action: z.literal("cancel-turn"),
  conversation: z.uuid(),
  turn: z.uuid(),
  attempt: z.uuid(),
});
export const recoveryEnvelope = z.discriminatedUnion("action", [
  startTurn,
  startTurn.extend({action:z.literal("temporary-turn")}),
  continueTurn,
]);

const jsonObject = (v: unknown) =>
  v && typeof v === "object" ? (v as Record<string, unknown>) : {};

// Only the missing-coverage key is normalized. Never change the submitted
// plan, receipt, or trace. Keep the window, mode and full paired binding.
function lockParameterKey(input: unknown) {
  const plan = operations["constraint.preview"].safeParse(input).data;
  if (!plan) return;
  const { rule, ...target } = plan;
  if (rule.kind !== "manual") return "lock-parameters:" + hash(plan);

  // Both card orders name the same physical hand. With a forced action,
  // spelling out the remaining zero weights makes no difference in node-lock/2.
  const rows = Object.entries(rule.rows).map(([combo, weights]) => {
    const hand = [combo.slice(0, 2), combo.slice(2)].sort().join("");
    const nonzero = Object.entries(weights).filter(([, weight]) => weight !== 0);
    const forced = plan.paired && nonzero.length === 1 && nonzero[0][1] === 1;
    return [hand, forced ? Object.fromEntries(nonzero) : weights] as const;
  });
  if (!rows.length || new Set(rows.map(([hand]) => hand)).size !== rows.length)
    return;
  return "lock-parameters:" + hash({
    ...target,
    rule: { kind: rule.kind, rows: Object.fromEntries(rows) },
  });
}

function normalizedFocus(q: Question): z.infer<typeof focusFields> {
  return focusFields.parse({
    focus: q.focus,
    selection: q.selection,
    fixedReasoning: q.fixedReasoning,
  });
}
function configScope(config: Question["config"], fixedReasoning?: true) {
  // A profile identifies the local permission boundary; neither credentials nor their hashes are retained.
  return hash([
    agentEndpoint(config),
    config.provider,
    config.model,
    config.profileId ?? null,
    config.reasoning ?? null,
    config.researchBudget ?? null,
    "study-access/1",config.grant??{read:"current",plans:false},
    !!fixedReasoning,
    ...(config.compatibleStream?[config.compatibleStream]:[]),
    ...(config.researchMode === "verified" ? ["workflow/3"] : []),
    // Preserve scope hashes for all historical configurations without overrides.
    ...(config.maxOutputTokens === undefined && config.maxModelRequests === undefined && config.maxToolRounds === undefined
      ? [] : [config.maxOutputTokens ?? null, config.maxModelRequests ?? null, config.maxToolRounds ?? null]),
  ]);
}
function scope(
  conversation: string,
  config: Question["config"],
  fixedReasoning?: true,
) {
  return hash([conversation, configScope(config, fixedReasoning)]);
}
export function secretText(question: string, key?: string) {
  return (
    /(?:sk-[A-Za-z0-9_-]{12,}|Bearer\s+[A-Za-z0-9._~+/-]{8,}|(?:api[_ -]?key|password|secret|authorization|token)\s*[:=]\s*\S{6,})/i.test(
      question,
    ) || !!(key && key.length >= 8 && question.includes(key))
  );
}
export function evidenceIdentity(
  data: unknown,
  seat?: 0 | 1,
): HarnessNodeIdentity | undefined {
  const r = jsonObject(data),
    node = jsonObject(r.node),
    proof = jsonObject(r.proof);
  const equity=r.kind==="reached-equity-only"?equityResult.safeParse(r):undefined;
  const i = harnessNodeIdentity.safeParse(
    proof.identity ?? r.harnessIdentity ?? node.harnessIdentity ?? (equity?.success?equity.data.identity:undefined),
  );
  if (!i.success) return;
  if (seat !== undefined && i.data.seat !== seat) return;
  return i.data;
}
export function sameImmutable(a: HarnessNodeIdentity, b: HarnessNodeIdentity) {
  // A strategy-only check cannot establish newly evaluated values. The
  // immutable manifest, physical node, menu and encoding still must match.
  const omit = (x: HarnessNodeIdentity) => ({
    ...x,
    valueAvailability: undefined,
    evaluatorSha256: undefined,
  });
  return hash(omit(a)) === hash(omit(b));
}
// node.inspect describes the acting player. It authenticates the shared
// immutable node (including both actions and actor), never the requested hand.
// The archived seat remains part of the canonical key, receipt and payload.
export function confirmsReadMenu(
  menu: HarnessNodeIdentity | undefined,
  prior: HarnessNodeIdentity,
  name: ResearchOperation,
  input: unknown,
) {
  if (!menu || prior.valueAvailability === "fixed-policy-ready") return false;
  if (menu.seat === prior.seat) return sameImmutable(menu, prior);
  if (menu.kind !== "decision" || menu.seat !== menu.actor ||
      prior.kind !== "decision" || prior.actor !== menu.actor) return false;
  const query = operations[name].safeParse(input);
  if (!query.success || !("seat" in query.data) || query.data.seat !== prior.seat ||
      !("studyId" in query.data) || query.data.studyId !== prior.studyId ||
      !("path" in query.data) || hash(query.data.path) !== hash(prior.path)) return false;
  // Derive the expected actor menu from the already seat-authenticated receipt.
  // Never convert or replace the returned range, combo or proof identity.
  return sameImmutable(menu, { ...prior, seat: prior.actor });
}
// Pending evidence treats a physical pair as unordered. Do not normalize
// actual receipt/query hashes or collapse strategy and value requests.
export function readCoverageKey(name: ResearchOperation, input: unknown, strategyOnly = false) {
  if (name === "combo.inspect") {
    const q = operations[name].safeParse(input);
    if (q.success) return name + hash({
      ...q.data, combo: q.data.combo.match(/../g)!.sort(), includeValues: !strategyOnly && !!q.data.includeValues,
    });
  }
  return name + hash(input);
}
function replayInput(
  name: ResearchOperation,
  input: unknown,
): ReplayEntry | undefined {
  if (!replayName.safeParse(name).success || !Object.hasOwn(operations, name))
    return;
  const parsed = operations[name].safeParse(input);
  if (!parsed.success) return;
  const grouped = name === "range.analyze" || name === "range.contrast";
  const matrix = grouped
    ? canonicalMatrixQuery(
        parsed.data as RangeAnalyzeQuery | RangeContrastQuery,
      )
    : undefined;
  const canonical = (matrix ?? parsed.data) as Record<string, unknown>;
  const allowedKeys = new Set([
    "studyId",
    "path",
    "seat",
    "combo",
    "hand",
    "includeLedger",
    "includeValues",
    "groups",
    "left",
    "right",
    "match",
    "matchedWeight",
    "sampleLimit",
  ]);
  if (Object.keys(canonical).some((k) => !allowedKeys.has(k))) return;
  const encoded = JSON.stringify(canonical);
  if (encoded.length > 12000 || secretText(encoded)) return;
  return {
    operation: name as ReplayEntry["operation"],
    input: canonical,
    querySha256: matrix ? matrixQuerySha(matrix) : hash(canonical),
  };
}
export function canonicalReplayKey(name: ResearchOperation, input: unknown) {
  const entry = replayInput(name, input);
  return entry ? entry.operation + entry.querySha256 : undefined;
}
function validReplay(r: ReplayEntry) {
  const a = replayInput(r.operation as ResearchOperation, r.input);
  return !!a && a.querySha256 === r.querySha256;
}
function publicList(x: RecordBody) {
  return {
    ...x.focus,
    attempt: x.checkpoint.attempt,
    question: x.checkpoint.question,
    createdAtMs: x.checkpoint.createdAtMs,
    expiresAtMs: x.checkpoint.expiresAtMs,
  };
}
export function failureForTool(code: string): Failure {
  if (code === "INFORMATION_RESTRICTED") return "revoked";
  if (code === "POLICY_VALUE_CANCELLED") return "cancelled";
  if (
    [
      "VIEW_UNAVAILABLE",
      "EVIDENCE_MISMATCH",
      "POLICY_VALUE_IDENTITY",
      "STUDY_NOT_FOUND",
      "UNKNOWN_BOARD",
      "INVALID_PATH",
      "OFFLINE_ARCHIVE_INVALID",
    ].includes(code)
  )
    return "stale-context";
  if (
    [
      "RESEARCH_BUDGET_EXHAUSTED",
      "EVIDENCE_LIMIT",
      "POLICY_VALUE_RESOURCE_LIMIT",
      "POLICY_VALUE_TIMEOUT",
      "RESOURCE_LIMIT",
    ].includes(code)
  )
    return "budget";
  return "tool-failure";
}
export function recoveryStore(directory: string | undefined, now = Date.now) {
  const home = directory
    ? join(directory, "agent-turn-checkpoints")
    : undefined;
  const active = new Set<string>();
  const warm = new Map<
    string,
    { expires: number; entries: Map<string, ResearchReply> }
  >();
  function path(id: string) {
    return join(home!, id + ".json");
  }
  function safeHome() {
    if (!home) return false;
    try {
      const st = lstatSync(home);
      return st.isDirectory() && !st.isSymbolicLink();
    } catch {
      return false;
    }
  }
  function read(id: string) {
    if (!safeHome() || !z.uuid().safeParse(id).success) return;
    try {
      const file = path(id),
        stats = lstatSync(file);
      if (!stats.isFile() || stats.isSymbolicLink() || stats.size > maxBytes)
        return;
      const parsed = fileSchema.parse(JSON.parse(readFileSync(file, "utf8")));
      const b = parsed.body,
        c = b.checkpoint,
        a = c.attempt;
      if (
        a.attempt !== id ||
        c.expiresAtMs <= now() ||
        hash(b) !== parsed.digest ||
        hash({ ...c, integritySha256: undefined }) !== c.integritySha256 ||
        b.replay.some(
          (r) =>
            !validReplay(r) ||
            !a.evidence.some(
              (e) =>
                e.operation === r.operation && e.querySha256 === r.querySha256,
            ),
        )
      )
        return;
      return b;
    } catch {
      return;
    }
  }
  function remove(id: string) {
    if (safeHome())
      try {
        rmSync(path(id), { force: true });
      } catch {
        /* no provider retry on storage failure */
      }
  }
  function entries() {
    if (!home || !safeHome()) return [];
    try {
      return readdirSync(home)
        .filter((n) => /^[a-f\d-]{36}\.json$/i.test(n))
        .map((n) => n.slice(0, -5))
        .filter((id) => !active.has(id));
    } catch {
      return [];
    }
  }
  function prune() {
    const valid = entries().flatMap((id) => {
      const b = read(id);
      if (!b) {
        remove(id);
        return [];
      }
      return [b];
    });
    valid.sort((a, b) => b.checkpoint.createdAtMs - a.checkpoint.createdAtMs);
    for (const b of valid.slice(maxFiles - 1))
      remove(b.checkpoint.attempt.attempt);
  }
  function write(b: RecordBody): boolean {
    if (!home) return false;
    const id = b.checkpoint.attempt.attempt;
    const tmp = join(home, id + "." + randomUUID() + ".tmp");
    try {
      const body = recordSchema.parse(b);
      const encoded = JSON.stringify({
        version: harnessVersion,
        body,
        digest: hash(body),
      });
      if (Buffer.byteLength(encoded) > maxBytes) return false;
      mkdirSync(home, { recursive: true });
      if (!safeHome()) return false;
      prune();
      writeFileSync(tmp, encoded, { flag: "wx", mode: 0o600, flush: true });
      renameSync(tmp, path(id));
      return true;
    } catch {
      return false;
    } finally {
      try {
        rmSync(tmp, { force: true });
      } catch {}
    }
  }
  function list(conversation: string | undefined, config: Question["config"]) {
    return entries()
      .flatMap((id) => {
        const b = read(id);
        if (!b) return [];
        const a = b.checkpoint.attempt;
        return (!conversation || a.conversation === conversation) &&
          a.authorizationScopeSha256 ===
            scope(a.conversation, config, b.focus.fixedReasoning)
          ? [publicList(b)]
          : [];
      })
      .sort((a, b) => b.createdAtMs - a.createdAtMs)
      .slice(0, maxFiles);
  }
  function consume(
    conversation: string,
    parent: string,
    q: Question,
  ): { body: RecordBody; warm?: Map<string, ResearchReply> } | undefined {
    if (!home || !safeHome() || active.has(parent)) return;
    const b = read(parent);
    if (!b) return;
    const c = b.checkpoint,
      a = c.attempt;
    if (
      a.conversation !== conversation ||
      a.authorizationScopeSha256 !==
        scope(conversation, q.config, q.fixedReasoning) ||
      c.question !== q.question ||
      hash(b.focus) !== hash(normalizedFocus(q)) ||
      a.turn === q.turn ||
      q.resultJobId ||
      secretText(q.question, q.config.key)
    )
      return;
    // Atomic consume. A second request cannot replay this authorization.
    try {
      const consumed = join(home, parent + "." + randomUUID() + ".consumed");
      renameSync(path(parent), consumed);
      try {
        rmSync(consumed, { force: true });
      } catch {}
      const retained = warm.get(parent);
      warm.delete(parent);
      return {
        body: b,
        warm:
          retained && retained.expires > now() ? retained.entries : undefined,
      };
    } catch {
      return;
    }
  }
  function create(
    conversation: string,
    q: Question,
    resume?: { body: RecordBody; warm?: Map<string, ResearchReply> },
  ) {
    const parent = resume?.body;
    const id = randomUUID(),
      created = now(),
      authScope = scope(conversation, q.config, q.fixedReasoning);
    const refs = new Map<string, PublicRef>(),
      replay = new Map<string, ReplayEntry>(),
      failed = new Map<string, string>(),
      sideEffects = new Set<string>();
    const memory = new Map<string, ResearchReply>();
    let memoryBytes = 0;
    let frozen: HarnessNodeIdentity | null = null,
      viewRevision: string | null = null,
      budget: TurnBudgetReceipt | null = null,
      resolvedScope: string | null = null,
      closed = false,
      blocked = false,
      terminalFailure: Failure = "none";
    active.add(id);
    const identityEqual = (a: HarnessNodeIdentity, b: HarnessNodeIdentity) =>
      sameImmutable(a, b);
    function missing() {
      return [...new Set(failed.values())].slice(0, 16);
    }
    function coverage(state: "complete" | "partial" | "unanswered") {
      return answerCoverage.parse({
        state,
        verified: [...refs.values()].map((x) => x.receiptSha256),
        missing:
          state === "complete"
            ? []
            : missing().length
              ? missing()
              : ["ANSWER_INCOMPLETE"],
      });
    }
    function attempt(
      state: TurnAttempt["state"],
      failure: Failure,
      recovery: TurnAttempt["recovery"],
    ) {
      return turnAttempt.parse({
        version: harnessVersion,
        conversation,
        turn: q.turn,
        attempt: id,
        parentAttempt: parent?.checkpoint.attempt.attempt ?? null,
        state,
        failure,
        authorizationScopeSha256: authScope,
        frozenIdentity: frozen,
        viewRevision,
        coverage: coverage(
          state === "complete"
            ? "complete"
            : refs.size
              ? "partial"
              : "unanswered",
        ),
        budget,
        evidence: [...refs.values()],
        sideEffectIds: [...sideEffects],
        recovery,
      });
    }
    function canContinue(failure: Failure) {
      const gaps = missing();
      // A readable answer with only immutable archive omissions cannot be
      // improved by another paid request at that same frozen source. This
      // must NOT suppress recovery of an interrupted provider synthesis.
      if (
        failure === "tool-failure" &&
        gaps.length &&
        gaps.every(
          (code) =>
            code === "RANGE_EVIDENCE_INCOMPLETE" ||
            code === "VALUE_ABSENT_IN_ARCHIVE",
        )
      )
        return false;
      return (
        !!home &&
        !blocked &&
        !q.resultJobId &&
        !secretText(q.question, q.config.key) &&
        !!q.focus &&
        !!frozen &&
        refs.size > 0 &&
        ![
          "none",
          "cancelled",
          "revoked",
          "stale-context",
          "provider-auth",
          "provider-protocol",
        ].includes(failure)
      );
    }
    function save(
      failure: Failure,
      state: "partial" | "interrupted" | "failed",
    ) {
      if (!canContinue(failure)) return false;
      const a = attempt(state, failure, "explicit-continue");
      const c = {
        version: harnessVersion,
        attempt: a,
        question: q.question,
        createdAtMs: created,
        expiresAtMs: created + ttl,
        publicAnswer: null,
      };
      const checkpoint = turnCheckpoint.parse({
        ...c,
        integritySha256: hash(c),
      });
      return write({
        checkpoint,
        focus: normalizedFocus(q),
        resolvedScopeSha256: resolvedScope,
        replay: [...replay.values()],
      });
    }
    function shadow() {
      if (!closed) save("interrupted", "interrupted");
    }
    function resolved(config: Question["config"]) {
      resolvedScope = configScope(config, q.fixedReasoning);
      if (secretText(q.question, config.key)) markBlocked();
      if (parent && parent.resolvedScopeSha256 !== resolvedScope)
        throw Object.assign(Error("Recovery model settings changed."), {
          code: "STALE_CONTEXT",
        });
    }
    function setBudget(r: TurnBudgetReceipt) {
      budget = r;
    }
    function markFailure(f: Failure) {
      if (f !== "none") terminalFailure = f;
    }
    function markBlocked() {
      blocked = true;
      remove(id);
    }
    function markSideEffect(id: string) {
      if (z.uuid().safeParse(id).success && sideEffects.size < 16)
        sideEffects.add(id);
      markBlocked();
    }
    function noteMissing(code: string) {
      failed.set(
        "missing:" + code,
        safeCodes.test(code) ? code : "RESEARCH_FAILED",
      );
    }
    function track(
      name: ResearchOperation,
      input: unknown,
      result: ResearchReply,
      receipt?: string,
      revision?: string,
      read: "authenticated" | "verified-reuse" = "authenticated",
    ): PublicRef | undefined {
      if (name === "constraint.preview") {
        const parameterKey = lockParameterKey(input);
        if (!result.ok) {
          // A later preview, even with identical inputs, cannot repair a
          // permission, resource, evidence or other non-parameter failure.
          if (result.code === "LOCK_INVALID" && parameterKey)
            failed.set(parameterKey, result.code);
          else noteMissing(result.code);
        } else if (parameterKey) {
          const data = jsonObject(result.data);
          if (
            data.pendingUserConfirmation === true &&
            data.submitted === false &&
            receipt === hash(data) &&
            data.plan && hash(data.plan) === hash(input)
          )
            failed.delete(parameterKey);
        }
        return;
      }
      const entry = replayInput(name, input),
        key = entry ? entry.operation + entry.querySha256 : name + hash(input);
      const gap = name === "combo.inspect" ? readCoverageKey(name, input) : key;
      if (!result.ok) {
        const code = safeCodes.test(result.code)
          ? result.code
          : "RESEARCH_FAILED";
        failed.set(gap, code);
        return;
      }
      if (name !== "combo.inspect") failed.delete(gap);
      if (!receipt || (!entry && name !== "view.current")) return;
      const target = (entry?.input ?? q.focus) as {
        seat?: 0 | 1;
        studyId: string;
        path: (number | string)[];
      } | null;
      if (!target) return;
      const identity = evidenceIdentity(result.data, target.seat);
      if (
        !identity ||
        identity.studyId !== target.studyId ||
        hash(identity.path) !== hash(target.path)
      )
        return;
      if (refs.size >= 32 && !refs.has(key)) return;
      const proof = jsonObject(jsonObject(result.data).proof);
      const group = name === "range.analyze" || name === "range.contrast";
      // The immutable local receipt and the canonical query must identify the
      // exact same physical result before it can enter a durable attempt.
      if (
        hash(result.data) !== receipt ||
        (group &&
          (!entry ||
            proof.querySha256 !== entry.querySha256 ||
            JSON.stringify(proof.identity) !== JSON.stringify(identity) ||
            !["read", "verified-reuse"].includes(String(proof.cache))))
      ) {
        terminalFailure = "stale-context";
        noteMissing("EVIDENCE_MISMATCH");
        markBlocked();
        return;
      }
      const ref = publicEvidenceRef.parse({
        receiptSha256: receipt,
        operation: name,
        identity,
        querySha256: entry?.querySha256 ?? hash({}),
        read: proof.cache === "verified-reuse" ? "verified-reuse" : read,
      });
      if (name === "combo.inspect") {
        const row = jsonObject(result.data);
        if (row.blocked !== true && typeof row.jointMass === "number" && row.jointMass > 0) {
          failed.delete(gap);
          // A fresh combined read also carries the hand strategy. The reverse
          // does not hold: a strategy receipt cannot repair a missing value.
          if (failed.size && Array.isArray(row.strategy) && row.strategy.length === identity.actions.length)
            failed.delete(readCoverageKey(name,input,true));
        }
      }
      refs.set(key, ref);
      if (entry) {
        replay.set(key, entry);
        const size = Buffer.byteLength(JSON.stringify(result));
        if (
          !memory.has(key) &&
          size <= 256 * 1024 &&
          memoryBytes + size <= 2 * 1024 * 1024
        ) {
          memory.set(key, result);
          memoryBytes += size;
        }
      }
      if (
        q.focus &&
        identity.studyId === q.focus.studyId &&
        hash(identity.path) === hash(q.focus.path) &&
        identity.seat === q.focus.seat
      ) {
        if (frozen && !identityEqual(frozen, identity)) {
          terminalFailure = "stale-context";
          markBlocked();
          return;
        }
        frozen ??= identity;
        viewRevision ??= revision ?? null;
      }
      if (proof.projection === "incomplete")
        failed.set(key, "RANGE_EVIDENCE_INCOMPLETE");
      if (
        (entry?.input as { includeValues?: boolean } | undefined)
          ?.includeValues &&
        ["deferred", "stored-deferred", "absent", "error"].includes(identity.valueAvailability)
      )
        failed.set(
          gap,
          identity.valueAvailability === "absent"
            ? "VALUE_ABSENT_IN_ARCHIVE"
            : "VALUE_UNAVAILABLE",
        );
      shadow();
      return ref;
    }
    function freeze(data: unknown, revision?: string) {
      const i = evidenceIdentity(data, q.focus?.seat);
      if (
        i &&
        q.focus &&
        i.studyId === q.focus.studyId &&
        hash(i.path) === hash(q.focus.path)
      ) {
        if (
          parent?.checkpoint.attempt.frozenIdentity &&
          !identityEqual(parent.checkpoint.attempt.frozenIdentity, i)
        )
          throw Object.assign(Error("Recovery context changed."), {
            code: "STALE_CONTEXT",
          });
        frozen = i;
        viewRevision = revision ?? null;
      } else if (parent)
        throw Object.assign(Error("Recovery context unavailable."), {
          code: "STALE_CONTEXT",
        });
    }
    function finish(state: TurnAttempt["state"], failure: Failure) {
      if (closed) throw Error("Already terminal");
      closed = true;
      active.delete(id);
      if (state === "complete" && missing().length) {
        state = "partial";
        failure = "tool-failure";
      }
      if (
        failure === "none" &&
        terminalFailure !== "none" &&
        state !== "complete"
      )
        failure = terminalFailure;
      const keep =
        (state === "partial" ||
          state === "interrupted" ||
          state === "failed") &&
        save(failure, state);
      if (!keep) remove(id);
      else if (memory.size) {
        warm.set(id, { expires: now() + 10 * 60 * 1000, entries: memory });
        while (warm.size > 4) warm.delete(warm.keys().next().value!);
      }
      if (!keep) memory.clear();
      return attempt(state, failure, keep ? "explicit-continue" : "none");
    }
    return {
      id,
      q,
      parent,
      attempt,
      track,
      freeze,
      markFailure,
      markBlocked,
      markSideEffect,
      noteMissing,
      setBudget,
      resolved,
      finish,
      shadow,
      get failure() {
        return terminalFailure;
      },
      get hasEvidence() {
        return refs.size > 0 || !!frozen;
      },
      get missing() {
        return missing();
      },
      canSynthesize(allowNoEvidence = false) {
        return (
          !blocked &&
          !closed &&
          (refs.size > 0 || allowNoEvidence) &&
          ![
            "revoked",
            "stale-context",
            "cancelled",
            "provider-auth",
            "provider-protocol",
          ].includes(terminalFailure)
        );
      },
      get replay() {
        return parent?.replay ?? [];
      },
      get recovery() {
        return !!parent;
      },
      hasOperation(name: string) {
        return [...refs.values()].some((r) => r.operation === name);
      },
      hasReadyValues() {
        return [...refs.values()].some((r) =>
          ["archived-ready", "fixed-policy-ready"].includes(
            r.identity.valueAvailability,
          ),
        );
      },
      get scope() {
        return authScope;
      },
      warmRead(entry: ReplayEntry) {
        return resume?.warm?.get(entry.operation + entry.querySha256);
      },
      priorRef(entry: ReplayEntry) {
        return parent?.checkpoint.attempt.evidence.find(
          (e) =>
            e.operation === entry.operation &&
            e.querySha256 === entry.querySha256,
        );
      },
      sameImmutable: identityEqual,
      known(name: ResearchOperation, input: unknown) {
        const e = replayInput(name, input);
        return e ? memory.get(e.operation + e.querySha256) : undefined;
      },
    };
  }
  // Drop resumable attempts, never notebook exchanges or research jobs.
  // A live attempt is separately cancelled before it can save a retry.
  function revoke(conversation: string) {
    for (const id of entries()) {
      if (read(id)?.checkpoint.attempt.conversation !== conversation) continue;
      warm.delete(id);
      remove(id);
      if (read(id)) throw Error("Could not retire the saved attempt.");
    }
  }
  return { create, list, consume, revoke };
}
export type RecoveryTracker = ReturnType<
  ReturnType<typeof recoveryStore>["create"]
>;
