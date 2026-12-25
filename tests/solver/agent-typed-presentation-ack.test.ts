import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { researchService } from "../../runtime/research/service.ts";
import type { OfflineStudies } from "../../runtime/analysis/offline-study.ts";
import {
  harnessVersion,
  presentationTarget,
  presentationAck,
  turnAttempt,
} from "../../contracts/research-harness.ts";
const studyId = "a".repeat(64),
  gameId = "b".repeat(64),
  contextId = "c".repeat(64);
const board = ["9c", "6s", "2d"],
  focus = { studyId, path: [], seat: 0 as const, panel: "strategy" };
const combo = "7h7d",
  actions = ["check", "bet-to:500"];
// Independent renderer witness from the actual controlled archive fields,
// never copy command.proofTarget as proof of an actual displayed position.
const renderWitness = () =>
  presentationTarget.parse({
    identity: {
      version: harnessVersion,
      studyId,
      gameId,
      contextId,
      path: [],
      seat: 0,
      archiveKind: "policy-lossless-1",
      rootBoard: board,
      board,
      kind: "decision",
      actor: 0,
      actions,
      scope: "complete-tree",
      encoding: "raw-average-fp32",
      valueAvailability: "deferred",
      evaluatorSha256: null,
    },
    panel: "strategy",
    combo,
  });
const renderFocus = { ...focus, combo };
async function listen(server: Server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return "http://127.0.0.1:" + (server.address() as { port: number }).port;
}
async function close(server: Server) {
  server.closeAllConnections();
  await new Promise<void>((r) => server.close(() => r()));
}
type Mode =
  | "good"
  | "foreign"
  | "wrong-seat"
  | "bad-actual"
  | "no-proof"
  | "wrong-board"
  | "wrong-menu"
  | "wrong-encoding"
  | "wrong-combo"
  | "stale-source"
  | "missing"
  | "cancelled"
  | "timeout"
  | "legacy";
async function exercise(mode: Mode) {
  const directory = mkdtempSync(join(tmpdir(), "ask-typed-display-"));
  let context = mode === "no-proof" ? "unverified-context" : contextId,
    reads = 0,
    hold = false,
    allow = true;
  let startedFresh!: () => void;
  const freshStarted = new Promise<void>((r) => (startedFresh = r));
  const node = {
    gameId,
    path: [],
    board,
    kind: "decision" as const,
    actor: 0 as const,
    actions,
    potBb: 20,
    absoluteReach: 1,
    frequencies: [0.5, 0.5],
    ev: [null, null],
    eq: [null, null],
    eqr: [null, null],
  };
  const rows = [
    {
      combo,
      handClass: "77",
      reach: 1,
      opponentMass: 1,
      jointMass: 1,
      blocked: false,
      eq: null,
      ev: null,
      eqr: null,
      strategy: [0.5, 0.5],
      actionEv: null,
      bestEvBb: null,
      actionLossBb: null,
      strategyLossBb: null,
    },
  ];
  const studies = {
    hasArchive: async () => true,
    researchIndices: async () => "",
    research: async (_id: unknown, _path: unknown, seat?: number) => {
      reads++;
      if (hold) {
        startedFresh();
        return new Promise(() => {});
      }
      return {
        node,
        meta: {
          gameId,
          contextId: context,
          scope: "complete-tree",
          mode: "equilibrium",
          game: { board, paidBb: [0, 0] },
          units: { amount: "cbb", ev: "display-bb", frequency: "fraction" },
          strategyEncoding: "raw-average-fp32",
          provenance: {},
        },
        rootPotBb: 20,
        valueStatus: "deferred",
        report:
          seat === undefined
            ? undefined
            : { node, seat, rows, jointMass: 1, classes: {} },
      };
    },
  } as unknown as OfflineStudies;
  const app = researchService(
    studies,
    () => allow,
    undefined,
    undefined,
    join(directory, "research-knowledge.sqlite"),
  );
  const requests: any[] = [];
  const provider = createServer(async (req, res) => {
    let raw = "";
    for await (const c of req) raw += c.toString();
    requests.push(JSON.parse(raw));
    const content =
      requests.length === 1
        ? {
            finish_reason: "tool_calls",
            message: {
              content: null,
              tool_calls: [
                {
                  id: "display",
                  type: "function",
                  function: {
                    name: "view_show",
                    arguments: JSON.stringify({
                      studyId,
                      path: [],
                      seat: 0,
                      panel: "strategy",
                      combo,
                    }),
                  },
                },
              ],
            },
          }
        : {
            finish_reason: "stop",
            message: { content: "Checked presentation status." },
          };
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({ choices: [content], usage: { completion_tokens: 10 } }),
    );
  });
  const endpoint = (await listen(provider)) + "/chat/completions";
  const token = randomUUID();
  const serviceHttp = createServer(async (req, res) => {
    if (req.headers.authorization !== token) {
      res.writeHead(403);
      res.end();
      return;
    }
    let body = "";
    for await (const c of req) body += c.toString();
    await app.agent.serve(JSON.parse(body), res);
  });
  const url = await listen(serviceHttp),
    post = (raw: unknown) =>
      fetch(url, {
        method: "POST",
        headers: { authorization: token, "content-type": "application/json" },
        body: JSON.stringify(raw),
      });
  const conversation = randomUUID(),
    turn = randomUUID(),
    config = {
      provider: "compatible",
      model: "fixture",
      key: "",
      endpoint,
      researchBudget: "standard",
    };
  const request = {
    turn,
    config,
    focus,
    question: "Show this node; don't look up local theory.",
    history: [],
  };
  const events: any[] = [];
  let before = 0,
    displayId = "",
    initialRevision: string | undefined;
  try {
    const result = await post(
      mode === "legacy"
        ? request
        : { action: "start-turn", conversation, request },
    );
    const reader = result.body!.getReader();
    let buffer = "";
    const decoder = new TextDecoder();
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      buffer += decoder.decode(chunk.value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop()!;
      for (const line of lines) {
        if (!line) continue;
        const e = JSON.parse(line);
        events.push(e);
        if (e.type === "attempt" && e.attempt.state === "running")
          initialRevision = e.attempt.viewRevision;
        if (e.type !== "display") continue;
        const command = e.command;
        displayId = command.id;
        before = reads;
        if (mode === "legacy") assert.equal(command.proofTarget, undefined);
        else assert.deepEqual(command.proofTarget, renderWitness());
        const actual = renderWitness();
        if (mode === "bad-actual") actual.identity.contextId = "d".repeat(64);
        if (mode === "wrong-board") {
          actual.identity.board = ["8c", "6s", "2d"];
          actual.identity.rootBoard = ["8c", "6s", "2d"];
        }
        if (mode === "wrong-menu")
          actual.identity.actions = ["check", "bet-to:600"];
        if (mode === "wrong-encoding")
          actual.identity.encoding = "different-policy";
        if (mode === "wrong-combo") actual.combo = "8h8d";
        if (mode === "stale-source") context = "d".repeat(64);
        if (mode === "cancelled" || mode === "timeout") hold = true;
        if (mode === "foreign") {
          const rejected = await (
            await post({
              action: "ack",
              turn: randomUUID(),
              id: displayId,
              focus: renderFocus,
              actual,
            })
          ).json();
          assert.equal(
            rejected.ok,
            false,
            "foreign turn must not consume pending request",
          );
        }
        const ack = await (
          await post({
            action: "ack",
            turn,
            id: displayId,
            focus:
              mode === "wrong-seat" ? { ...renderFocus, seat: 1 } : renderFocus,
            ...(mode === "missing" || mode === "legacy" ? {} : { actual }),
          })
        ).json();
        assert.equal(ack.ok, true);
        if (mode === "cancelled") {
          await freshStarted;
          const running = events.find((e) => e.type === "attempt").attempt;
          const cancelled = await (
            await post({
              action: "cancel-turn",
              conversation,
              turn,
              attempt: running.attempt,
            })
          ).json();
          assert.equal(cancelled.ok, true);
        }
      }
    }
    if (buffer.trim()) events.push(JSON.parse(buffer));
    const typed = events
      .filter((e) => e.type === "presentation-ack")
      .map((e) => presentationAck.parse(e.ack));
    if (mode === "no-proof") {
      assert.equal(displayId, "");
      assert.equal(typed.length, 0);
      assert.equal(
        JSON.parse(
          requests[1].messages.find((m: any) => m.role === "tool").content,
        ).ok,
        false,
      );
      return;
    }
    if (mode === "legacy") {
      assert.equal(typed.length, 0);
      assert.equal(requests.length, 2);
      assert.equal(
        JSON.parse(
          requests[1].messages.find((m: any) => m.role === "tool").content,
        ).data.status,
        "shown",
      );
    } else {
      assert.equal(typed.length, 1, JSON.stringify(events));
      const ack = typed[0];
      assert.equal(ack.turn, turn);
      assert.equal(ack.requestId, displayId);
      const terminal = turnAttempt.parse(
        events.filter((e) => e.type === "attempt").at(-1).attempt,
      );
      assert(
        events.findIndex((e) => e.type === "presentation-ack") <
          events.lastIndexOf(events.filter((e) => e.type === "attempt").at(-1)),
      );
      if (mode === "good" || mode === "foreign") {
        assert.equal(ack.status, "rendered");
        assert.deepEqual(ack.actual, renderWitness());
        assert.equal(
          reads,
          before + 1,
          "fresh source identity read must happen after real ACK",
        );
        assert.notEqual(ack.viewRevision, terminal.viewRevision);
        assert.notEqual(ack.viewRevision, initialRevision);
        assert.equal(
          JSON.parse(
            requests[1].messages.find((m: any) => m.role === "tool").content,
          ).data.status,
          "shown",
        );
      } else {
        assert.equal(ack.actual, null);
        assert.equal(
          ack.status,
          mode === "missing" || mode === "timeout"
            ? "unavailable"
            : mode === "cancelled"
              ? "cancelled"
              : "stale",
        );
        if (mode === "cancelled") {
          assert.equal(terminal.state, "cancelled");
          assert.equal(requests.length, 1);
        } else {
          assert.equal(
            JSON.parse(
              requests[1].messages.find((m: any) => m.role === "tool").content,
            ).ok,
            false,
          );
        }
      }
    }
    const replay = await (
      await post({
        action: "ack",
        turn,
        id: displayId,
        focus: renderFocus,
        actual: renderWitness(),
      })
    ).json();
    assert.equal(replay.ok, false);
    if (mode === "legacy") {
      const manual = await (
        await post({
          action: "locate",
          target: { studyId, path: [], seat: 0, panel: "strategy", combo },
        })
      ).json();
      assert.equal(manual.ok, true);
      assert.equal(manual.data.proofTarget, undefined);
    }
    allow = false;
  } finally {
    await app.close();
    await close(serviceHttp);
    await close(provider);
    rmSync(directory, { recursive: true, force: true });
  }
}
test(
  "typed display requires independently rendered exact focus, then fresh archive identity and new revision",
  { timeout: 10000 },
  async () => {
    for (const mode of [
      "good",
      "foreign",
      "wrong-seat",
      "bad-actual",
      "no-proof",
      "wrong-board",
      "wrong-menu",
      "wrong-encoding",
      "wrong-combo",
      "stale-source",
      "missing",
    ] as Mode[])
      await exercise(mode);
  },
);
test(
  "typed display cancellation and hung fresh source revalidation terminate without a false shown result",
  { timeout: 10000 },
  async () => {
    await exercise("cancelled");
    await exercise("timeout");
  },
);
test(
  "legacy presentation keeps old focus ACK and cannot emit a typed receipt",
  { timeout: 5000 },
  async () => {
    await exercise("legacy");
  },
);
