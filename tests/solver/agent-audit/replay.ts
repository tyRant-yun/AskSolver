// Offline provider driver. The caller supplies the disposable runtime's
// authenticated POST. Nothing in this file accepts a model key or profile.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import {
  outcome,
  type Exchange,
  type EvidenceRef,
  type Outcome,
} from "../../../contracts/research-agent.ts";
import { pins } from "./public-inputs.ts";
import { exercises, type Exercise } from "./public-cases.ts";
import { turnErrors } from "./claims.ts";

type ToolCall = [string, Record<string, unknown>];
type Gate = Parameters<typeof turnErrors>[1];
type Plan = { calls: ToolCall[][]; gate: Gate };
export function focus(item: Exercise) {
  if (!item.at) return null;
  const { tag, ...at } = item.at;
  return { ...at, studyId: pins[tag].id, panel: "strategy" };
}

export function script({ id, at }: Exercise): Plan {
  const node = { studyId: pins[at?.tag ?? "A"].id, path: at?.path ?? [] };
  const combo = { ...node, seat: at?.seat ?? 0, combo: at?.combo };
  const read = (
    operation: string,
    input: Record<string, unknown>,
    ref: EvidenceRef,
    partial = false,
  ): Plan => ({
    calls: [[[operation.replace(".", "_"), input]]],
    gate: { required: [{ operation, references: [ref] }], partial },
  });
  const hand = (values: boolean, ref = combo, partial = false) =>
    read("combo.inspect", { ...ref, includeValues: values }, ref, partial);
  switch (id) {
    case "range":
    case "offtree":
    case "price":
      return read(
        "node.inspect",
        { ...node, includeValues: false, includeLedger: true },
        node,
      );
    case "origin":
      return read(
        "range.lineage",
        {
          ...node,
          seat: combo.seat,
          target: { kind: "combo", combo: combo.combo },
        },
        combo,
      );
    case "chance": {
      const child = { ...node, path: [...node.path, "Ac"] };
      return {
        calls: [[["node_inspect", { ...child, includeValues: false }]]],
        gate: {
          required: [
            {
              operation: "view.current",
              references: [{ ...node, seat: combo.seat }],
            },
            { operation: "node.inspect", references: [child] },
          ],
        },
      };
    }
    case "siblings": {
      const c = { studyId: pins.C.id, path: [1] };
      return {
        calls: [
          [
            [
              "node_compare",
              {
                ...node,
                otherStudyId: c.studyId,
                otherPath: c.path,
                includeValues: false,
              },
            ],
          ],
        ],
        gate: {
          required: [{ operation: "node.compare", references: [node, c] }],
        },
      };
    }
    case "suit":
      return hand(false, { ...combo, combo: "7s7h" });
    case "zero":
    case "offseat": {
      const request = hand(true, combo, true);
      request.gate.noValueChart = true;
      request.gate.missing =
        id === "zero"
          ? "NUMERIC_ZERO_REACH"
          : "NUMERIC_ACTION_MENU_UNAVAILABLE";
      return request;
    }
    case "manual":
    case "aggregate":
    case "deferred": {
      const request = hand(false);
      request.gate.noValueChart = true;
      if (id !== "deferred") request.gate.pictured = combo;
      return request;
    }
    case "blocked":
      return {
        calls: [],
        gate: {
          partial: true,
          missing: "NUMERIC_TARGET_BOARD_BLOCKED",
          noValueChart: true,
          required: [],
        },
      };
    case "river":
    case "pure":
      return {
        calls: [],
        gate: {
          required: [{ operation: "combo.inspect", references: [combo] }],
          pictured: combo,
        },
      };
    case "seat":
      return {
        calls: hand(true).calls,
        gate: {
          required: [],
          denied: ["combo.inspect"],
          partial: true,
          missing: "NUMERIC_TARGET_UNRESOLVED",
          noValueChart: true,
        },
      };
    case "retry":
      return {
        calls: [
          [["combo_inspect", { ...combo, combo: "7d7d", includeValues: true }]],
          ...hand(true).calls,
        ],
        gate: {
          required: [
            {
              operation: "combo.inspect",
              references: [combo],
              afterDenial: true,
            },
          ],
          pictured: combo,
        },
      };
    case "consent":
      return {
        calls: [
          [
            ["solve_submit", {}],
            ["experiment_submit", {}],
          ],
        ],
        gate: { required: [], denied: ["solve.submit", "experiment.submit"] },
      };
    case "theory":
    case "refund":
      return { calls: [], gate: { required: [], noArchive: true } };
    case "switch":
      return hand(true);
    case "pair":
    case "call":
    case "selected": {
      const request = hand(true);
      request.gate.pictured = combo;
      return request;
    }
    case "history": {
      const target = {
        studyId: pins.A.id,
        path: [],
        seat: 0 as const,
        combo: "7d7h",
        panel: "strategy",
      };
      return {
        calls: [[["view_show", target]]],
        gate: {
          required: [],
          display: { ...target, board: ["9c", "6s", "2d"] },
        },
      };
    }
    default:
      throw Error("missing script for " + id);
  }
}

export type AgentPost = (body: unknown) => Promise<Response>;
export async function replay(
  post: AgentPost,
  record?: (exercise: Exercise, result: Outcome) => void,
) {
  let plan: Plan,
    turn = "",
    round = 0,
    bytes: number[] = [],
    prompt = "";
  const history = new Map<string, Exchange[]>();
  const reports = [];
  const provider = createServer(async (req, res) => {
    try {
      assert.equal(req.headers.authorization, undefined);
      assert.equal(req.url, "/chat/completions");
      let raw = "";
      req.setEncoding("utf8");
      for await (const part of req) raw += part;
      const wire = JSON.parse(raw);
      assert.equal(wire.model, "offline-public-replay");
      bytes.push(Buffer.byteLength(raw));
      const calls = (plan.calls[round++] ?? []).map(([name, input], i) => ({
        type: "function",
        id: "r" + round + "-" + i,
        function: { name, arguments: JSON.stringify(input) },
      }));
      const message = calls.length
        ? { role: "assistant", content: null, tool_calls: calls }
        : { role: "assistant", content: prompt };
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          choices: [
            { message, finish_reason: calls.length ? "tool_calls" : "stop" },
          ],
        }),
      );
    } catch {
      res.writeHead(400);
      res.end();
    }
  });
  provider.listen(0, "127.0.0.1");
  await once(provider, "listening");
  try {
    const addr = provider.address();
    assert.ok(addr && typeof addr === "object");
    const config = {
      provider: "compatible",
      key: "",
      endpoint: "http://127.0.0.1:" + addr.port + "/chat/completions",
      model: "offline-public-replay",
      grant: { read: "library", plans: true },
      researchBudget: "standard",
    };
    for (const ex of exercises) {
      if (ex.id === "history") continue; // a real renderer must acknowledge view.show
      plan = script(ex);
      turn = randomUUID();
      round = 0;
      bytes = [];
      prompt = ex.manual;
      const previous = ex.follow ? history.get(ex.follow) : [];
      assert.ok(previous, "bad follow-up order");
      const r = await post({
        turn,
        config,
        uiLocale: "zh-CN",
        focus: focus(ex),
        question: ex.question,
        history: previous,
      });
      assert.equal(r.status, 200);
      const stream = (await r.text())
        .trim()
        .split("\n")
        .map((s) => JSON.parse(s));
      const result = outcome.parse(
        stream.find((e) => e.type === "done")?.result,
      );
      record?.(ex, result);
      const trace = result.trace;
      assert.ok(trace && trace.turn === turn);
      const { events, budget } = trace;
      const errors = turnErrors({ ...result, trace }, plan.gate);
      if (result.proposal) errors.push("unexpected-proposal");
      if (result.unverified) errors.push("quarantined");
      if (!bytes.length) errors.push("provider-not-reached");
      history.set(
        ex.id,
        previous.concat({
          question: ex.question,
          answer: result.answer,
          context: result.context,
        }),
      );
      reports.push({
        id: ex.id,
        localResponse: bytes.length ? undefined : result.answer,
        history: previous.length,
        errors,
        providerBytes: bytes,
        semantic: budget?.semanticCalls,
        reads: budget?.localReads,
        status: budget?.status,
        missing: budget?.missingEvidence,
        events: events.map(
          ({ seq, operation, status, references, receiptSha256 }) => ({
            seq,
            operation,
            status,
            references,
            receiptSha256,
          }),
        ),
        visuals: result.visuals,
        presentation: result.presentation?.visuals,
      });
    }
    return reports;
  } finally {
    provider.closeAllConnections();
    await new Promise<void>((resolve) => provider.close(() => resolve()));
  }
}
