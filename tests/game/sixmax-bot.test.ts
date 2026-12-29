import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import {
  existsSync,
  readFileSync,
  renameSync,
  writeFileSync,
  mkdtempSync,
  rmSync,
  cpSync,
  appendFileSync,
  mkdirSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { AnalysisService } from "../../runtime/service.ts";
import { DiskStore } from "../../runtime/store.ts";
import {
  BotRegistry,
  SixmaxWorker,
  botCatalog,
} from "../../runtime/bots/registry.ts";
import {
  verifySixmaxPackage,
  desktopAdapter,
  desktopNotice,
  sixmaxInstallation,
  sixmaxAdapterDir,
  sixmaxId,
} from "../../runtime/bots/sixmax-package.ts";
import type { HandView } from "../../src/modules/play/domain.ts";
import type { BotRequest } from "../../contracts/bot.ts";

const request = (): BotRequest => ({
  contract: "riverline-bot/2",
  requestId: crypto.randomUUID(),
  handId: crypto.randomUUID(),
  sessionId: crypto.randomUUID(),
  revision: 0,
  sequence: 0,
  playerId: "six-player",
  originPlayers: 6,
  actor: 2,
  dealerSeat: 5,
  street: 0,
  ownCards: ["As", "Ad"],
  board: [],
  stacks: [9950, 9900, 10000, 10000, 10000, 10000],
  startingStacks: Array(6).fill(10000),
  bets: [50, 100, 0, 0, 0, 0],
  active: Array(6).fill(true),
  pot: 150,
  smallBlind: 50,
  bigBlind: 100,
  handIndex: 1,
  history: [],
  legal: [
    { kind: "fold" },
    { kind: "call", amount: 100 },
    { kind: "raise", min: 200, max: 10000 },
  ],
  seed: "sixmax-integration",
  budgetMs: 300,
});

test("sixmax bundle rejects altered bytes, unexpected modules and adapter bytecode before strategy import", () => {
  assert.equal(botCatalog().find((b) => b.id === sixmaxId)?.available, true);
  const root = mkdtempSync(join(tmpdir(), "sixmax-package-"));
  try {
    for (const mode of ["bytes", "module", "adapter-cache"]) {
      const adapter = join(root, mode);
      cpSync(sixmaxAdapterDir, adapter, { recursive: true });
      if (mode === "bytes")
        appendFileSync(
          join(adapter, "package/sixmax_bot/runtime.py"),
          "# changed\n",
        );
      else if (mode === "module")
        appendFileSync(
          join(adapter, "package/sixmax_bot/extra.py"),
          "raise Exception()\n",
        );
      else mkdirSync(join(adapter, "__pycache__"));
      assert.throws(() =>
        verifySixmaxPackage(join(adapter, "package"), adapter),
      );
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Desktop selects only the verified installed opponent, including its data notice", () => {
  const root = mkdtempSync(join(tmpdir(), "desktop-sixmax-"));
  const adapter = join(root, desktopAdapter),
    notice = join(root, desktopNotice);
  const issue = () => sixmaxInstallation(root, true).issue;
  try {
    assert.equal(issue(), "missing");
    cpSync(sixmaxAdapterDir, adapter, { recursive: true });
    renameSync(
      join(adapter, "package/sixmax_bot/data"),
      join(adapter, "package/sixmax_bot/tables"),
    );
    assert.equal(
      verifySixmaxPackage(join(adapter, "package"), adapter, true).id,
      sixmaxId,
    );
    assert.throws(() =>
      verifySixmaxPackage(join(adapter, "package"), adapter, false),
    );
    assert.equal(issue(), "package", "missing permission notice");
    cpSync("desktop/go/host/SIXMAX-NOTICE.md", notice);
    // A working local development Python cannot satisfy a Desktop installation.
    assert.equal(issue(), "runtime");
    appendFileSync(notice, "changed");
    assert.equal(issue(), "package");
    cpSync("desktop/go/host/SIXMAX-NOTICE.md", notice);
    const module = join(adapter, "package/sixmax_bot/runtime.py");
    appendFileSync(module, "\n# invalid\n");
    const source = JSON.parse(
      readFileSync(join(adapter, "source.json"), "utf8"),
    );
    source.files["sixmax_bot/runtime.py"] = createHash("sha256")
      .update(readFileSync(module))
      .digest("hex");
    for (const path of ["source.json", "package/manifest.json"])
      writeFileSync(join(adapter, path), JSON.stringify(source));
    assert.equal(
      issue(),
      "package",
      "consistent edited manifests must not grant trust",
    );
    assert.throws(() => verifySixmaxPackage(join(adapter, "package"), adapter));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("sixmax rejects invalid metadata, price, sequence, stale and unterminated frames", async () => {
  const hello = JSON.stringify({
    ready: true,
    contract: "riverline-bot/2",
    source: sixmaxId,
  });
  for (const mutation of [
    "reply.action.amount=10001",
    "reply.action.amount=250.5",
    "reply.action.kind='fold'",
    "reply.sequence++",
    "reply.handId=crypto.randomUUID()",
    "reply.elapsedMs=-1",
    "reply.elapsedMs=401",
    "reply.fallback='size_capped'",
    "reply.fallback='local_deadline'",
    "reply.fallback='policy_error'",
    "reply.action={kind:'call'};reply.fallback='size_below_min'",
    "reply.action={kind:'fold'};reply.fallback='unsupported_postflop_menu'",
    "reply.action={kind:'fold'};reply.fallback='unsupported_preflop_private_text'",
    "reply.fallback='private diagnostics'",
    "return console.log(hello)",
    "return process.stdout.write('x'.repeat(16385))",
  ]) {
    const script = `
      const hello=${JSON.stringify(hello)};console.log(hello);
      require("readline").createInterface({input:process.stdin}).on("line",line=>{
        const {handId,requestId,sequence,revision}=JSON.parse(line)
        const reply={handId,requestId,sequence,revision,source:"${sixmaxId}",elapsedMs:1,fallback:null,
          action:{kind:"raise",amount:250}}
        ${mutation};
        console.log(JSON.stringify({ok:true,reply}))
      })`;
    const registry = new BotRegistry(
      undefined,
      new SixmaxWorker({ binary: process.execPath, args: ["-e", script] }),
    );
    try {
      const result = await registry.decide(sixmaxId, request());
      assert.equal(result.executed, "legal-safe/1", mutation);
      assert.deepEqual(result.action, { kind: "fold" });
      assert(!result.fallback?.includes("private diagnostics"));
    } finally {
      await registry.close();
    }
  }
});

test("sixmax decision bounds a stalled replacement handshake and rejects concurrent requests", async () => {
  const worker = new SixmaxWorker({
    binary: process.execPath,
    args: ["-e", "setTimeout(()=>process.exit(0),3000)"],
  });
  try {
    const start = performance.now();
    const stalled = assert.rejects(
      worker.decide({ ...request(), budgetMs: 50 }),
      /本地截止超时/,
    );
    await assert.rejects(worker.decide(request()), /繁忙/);
    await stalled;
    await worker.close();
    assert(performance.now() - start < 1000);
  } finally {
    await worker.close();
  }
});

test("sixmax close joins a child during handshake and cannot expire a later generation", async () => {
  const dir = mkdtempSync(join(tmpdir(), "sixmax-stop-")),
    marker = join(dir, "ready");
  const script = `
    const fs=require("fs")
    const file=process.argv[1]
    if(!fs.existsSync(file)){
      fs.writeFileSync(file,String(process.pid))
      setTimeout(()=>process.exit(),10000)
    }else{
      console.log(JSON.stringify({ready:true,contract:"riverline-bot/2",source:"${sixmaxId}"}))
      require("readline").createInterface({input:process.stdin}).on("line",line=>{
        const {handId,requestId,sequence,revision}=JSON.parse(line)
        console.log(JSON.stringify({ok:true,reply:{handId,requestId,sequence,revision,
          source:"${sixmaxId}",elapsedMs:1,fallback:null,action:{kind:"raise",amount:267}}}))
      })
    }`;
  const worker = new SixmaxWorker({
    binary: process.execPath,
    args: ["-e", script, marker],
  });
  try {
    const started = worker.start();
    const rejected = assert.rejects(started, /已关闭/);
    for (let i = 0; !existsSync(marker) && i < 150; i++) await wait(10);
    const pid = Number(readFileSync(marker, "utf8"));
    assert(pid > 0);
    await worker.close();
    await rejected;
    assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
    await worker.start();
    const next = await worker.decide(request());
    assert.deepEqual(next.action, { kind: "raise", amount: 267 });
  } finally {
    await worker.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test(
  "sixmax worker enforces provider identity, timeout and malformed child isolation",
  { timeout: 15000 },
  async () => {
    for (const mode of [
      "silent",
      "late",
      "crash",
      "malformed",
      "wrong-source",
    ]) {
      const script = `console.log(JSON.stringify({ready:true,contract:'riverline-bot/2',source:'${sixmaxId}'}));require('readline').createInterface({input:process.stdin}).on('line',line=>{const r=JSON.parse(line);${mode === "crash" ? "process.exit(2)" : mode === "malformed" ? "console.log('bad-json')" : mode === "wrong-source" ? "console.log(JSON.stringify({ok:true,reply:{requestId:r.requestId,handId:r.handId,revision:r.revision,sequence:r.sequence,source:'hu-v2.2.2-experimental',action:{kind:'fold'},elapsedMs:1,fallback:null}}))" : mode === "late" ? "setTimeout(()=>console.log('{}'),2000)" : ""}});`;
      const worker = new SixmaxWorker({
        binary: process.execPath,
        args: ["-e", script],
      });
      const registry = new BotRegistry(undefined, worker);
      try {
        await registry.warm(sixmaxId);
        const start = performance.now();
        const reply = await registry.decide(sixmaxId, {
          ...request(),
          budgetMs: 60,
        });
        assert.equal(reply.executed, "legal-safe/1", mode);
        assert.equal(reply.action.kind, "fold");
        assert(performance.now() - start < 900, mode);
      } finally {
        await registry.close();
      }
    }
    const registry = new BotRegistry();
    try {
      const reply = await registry.decide(sixmaxId, request());
      assert.equal(reply.executed, sixmaxId);
      assert.equal(reply.action.kind, "raise");
      const timed = await registry.decide(sixmaxId, {
        ...request(),
        budgetMs: 1,
      });
      assert.equal(timed.executed, sixmaxId);
      assert.equal(timed.fallback, "local_deadline");
      assert.deepEqual(timed.action, { kind: "fold" });
      const fresh = await registry.decide(sixmaxId, request());
      assert.equal(fresh.executed, sixmaxId);
      assert.deepEqual(fresh.action, { kind: "raise", amount: 250 });
      const wrong = await registry.decide("hu-v2.2.2-experimental", request());
      assert.equal(wrong.executed, "legal-safe/1");
    } finally {
      await registry.close();
    }
  },
);

test("sixmax parent recovers in a new process when an old child never drains a large frame", async () => {
  const dir = mkdtempSync(join(tmpdir(), "sixmax-generation-"));
  // Fault injection only. A full contract-size frame stresses the parent pipe
  // without representing a real hand. The first child never reads stdin.
  const script = `
    const fs = require("node:fs");
    const old = !fs.existsSync(process.argv[1]);
    if (old) fs.writeFileSync(process.argv[1], "");
    const source = "${sixmaxId}";
    console.log(JSON.stringify({ ready: true, contract: "riverline-bot/2", source }));
    if (old) setTimeout(() => process.exit(), 3000);
    else require("node:readline").createInterface({input:process.stdin}).on("line", line => {
      const {requestId, handId, revision, sequence} = JSON.parse(line);
      console.log(JSON.stringify({ok:true,reply:{requestId, handId, revision, sequence, source,
        action:{kind:"raise",amount:267}, elapsedMs:1, fallback:null}}));
    });
  `;
  const worker = new SixmaxWorker({
    binary: process.execPath,
    args: ["-e", script, join(dir, "started")],
  });
  const registry = new BotRegistry(undefined, worker);
  try {
    await registry.warm(sixmaxId);
    const start = performance.now();
    const first = await registry.decide(sixmaxId, {
      ...request(),
      budgetMs: 50,
      sequence: 300,
      history: Array.from({ length: 300 }, () => ({
        actor: 2,
        kind: "check" as const,
        street: 0,
      })),
    });
    assert(performance.now() - start < 1000);
    assert.equal(first.executed, "legal-safe/1");
    assert.deepEqual(first.action, { kind: "fold" });
    const next = await registry.decide(sixmaxId, request());
    assert.equal(next.executed, sixmaxId);
    assert.deepEqual(next.action, { kind: "raise", amount: 267 });
  } finally {
    registry.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("sixmax missing opponent pauses direct writes and preserves the same marked hand", async () => {
  const directory = mkdtempSync(join(tmpdir(), "sixmax-repair-"));
  const app = new AnalysisService(new DiskStore(directory, "local"));
  const run = (tool: string, input: Record<string, unknown>) =>
    app.executeAsync(tool, {
      workspaceId: "local",
      expectedRevision: app.state.revision,
      requestId: crypto.randomUUID(),
      ...input,
    });
  const old = process.env.ASKSOLVER_BOT_PYTHON;
  const restore = () => {
    if (old === undefined) delete process.env.ASKSOLVER_BOT_PYTHON;
    else process.env.ASKSOLVER_BOT_PYTHON = old;
  };
  try {
    const dealt = await run("game_create", {
      players: 6,
      botId: sixmaxId,
      positionMode: "fixed",
      fixedPosition: 2,
    });
    assert(dealt.ok);
    const handId = (dealt.data as HandView).id;
    const mark = await run("game_mark", { handId, decision: 0 });
    assert(mark.ok);
    const hand = mark.data as HandView;
    const action = {
      handId,
      handRevision: hand.revision,
      kind: "raise",
      amount: 267,
    };
    process.env.ASKSOLVER_BOT_PYTHON = join(directory, "missing.exe");
    assert(!botCatalog().find((b) => b.id === sixmaxId)?.available);
    const refused = await run("game_act", action);
    assert(!refused.ok);
    assert.match(refused.message, /原包/);
    const latest = await run("game_get", { handId });
    assert(latest.ok);
    const persisted = latest.data as HandView;
    assert.deepEqual(persisted.marks, [0]);
    assert.equal(persisted.revision, hand.revision);
    assert.deepEqual(persisted.events, hand.events);
    assert.deepEqual(persisted.heroCards, hand.heroCards);
    restore();
    const resumed = await run("game_act", action);
    assert(resumed.ok);
    const h = resumed.data as HandView;
    assert.equal(h.id, handId);
    assert.equal(h.events[0].amount, 267);
    assert.equal(h.session?.botId, sixmaxId);
    assert(
      h.botDecisions?.length &&
        h.botDecisions.every((d) => d.executed === sixmaxId),
    );
  } finally {
    restore();
    await app.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test(
  "sixmax actual practice covers six Hero positions, next hand, restart and backup without HU fallback",
  { timeout: 60000 },
  async () => {
    const directory = mkdtempSync(join(tmpdir(), "sixmax-product-"));
    let service = new AnalysisService(new DiskStore(directory, "local"));
    const raw = (tool: string, input: Record<string, unknown> = {}) =>
      service.executeAsync(tool, {
        workspaceId: "local",
        requestId: crypto.randomUUID(),
        expectedRevision: service.state.revision,
        ...input,
      });
    const call = async <T>(
      tool: string,
      input: Record<string, unknown> = {},
    ): Promise<T> => {
      const r = await raw(tool, input);
      assert(r.ok, JSON.stringify(r));
      return r.data as T;
    };
    const finish = async (hand: HandView) => {
      let h = hand;
      for (let i = 0; !h.complete && i < 100; i++) {
        const a =
          h.legal.find((a) => a.kind === "check") ??
          h.legal.find((a) => a.kind === "call") ??
          h.legal[0];
        h = await call("game_act", {
          handId: h.id,
          handRevision: h.revision,
          kind: a.kind,
          ...(a.kind === "raise" ? { amount: a.min } : {}),
        });
      }
      assert(h.complete);
      assert.equal(
        h.payoffs.reduce((a, b) => a + b, 0),
        0,
      );
      assert(h.botDecisions!.length > 0);
      for (const d of h.botDecisions!) {
        assert.equal(d.requested, sixmaxId);
        assert.equal(d.executed, sixmaxId, JSON.stringify(d));
        assert(!d.fallback || d.fallback === "size_capped", JSON.stringify(d));
      }
      return h;
    };
    try {
      assert.equal(
        (await raw("game_create", { players: 2, botId: sixmaxId })).ok,
        false,
      );
      assert.equal(
        (
          await raw("game_create", {
            players: 6,
            botId: "hu-v2.2.2-experimental",
          })
        ).ok,
        false,
      );
      let last: HandView | undefined;
      for (let fixedPosition = 0; fixedPosition < 6; fixedPosition++) {
        const h = await call<HandView>("game_create", {
          players: 6,
          botId: sixmaxId,
          positionMode: "fixed",
          fixedPosition,
        });
        assert.equal(
          h.session!.positions[h.hero],
          ["SB", "BB", "UTG", "HJ", "CO", "BTN"][fixedPosition],
        );
        last = await finish(h);
      }
      const backup = await call("game_export");
      service.close();
      service = new AnalysisService(new DiskStore(directory, "local"));
      const restored = await call<HandView>("game_get", { handId: last!.id });
      assert.deepEqual(restored.botDecisions, last!.botDecisions);
      service.close();
      service = new AnalysisService(
        new DiskStore(join(directory, "imported"), "local"),
      );
      await call("game_import", { backup });
      const next = await call<HandView>("game_next", { handId: last!.id });
      assert.equal(next.session!.botId, sixmaxId);
      assert.equal(next.session!.handIndex, last!.session!.handIndex + 1);
      assert.equal(next.stackBb, 100);
      await finish(next);
    } finally {
      service.close();
      rmSync(directory, { recursive: true, force: true });
    }
  },
);
