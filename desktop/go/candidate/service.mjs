// Exercise the installed service and CLI in a separate synthetic workspace. No external listener.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { join } from "node:path";

const [app, output] = process.argv.slice(2);
const local = mkdtempSync(join(output, "cli-"));
const data = join(local, "AskSolver", "DesktopV1", "data");
mkdirSync(data, { recursive: true });
writeFileSync(join(data, "notices.local.v2.json"), JSON.stringify({
  schema: "asksolver.notices.preferences/2", enabled: false, remoteEstablished: false, read: {}, localRead: [],
}));
const isolated = path => ({
  SystemRoot: process.env.SystemRoot, LOCALAPPDATA: path, TEMP: path, TMP: path, APPDATA: path, USERPROFILE: path,
});
const id = randomBytes(32).toString("hex"), key = randomBytes(32).toString("hex");
const host = "127.0.0.1:51110", socketPath = "\\\\.\\pipe\\asksolver-go-" + id;
const child = spawn(process.execPath, [join(app,"runtime.mjs")], {
  cwd: app, env: isolated(data), windowsHide: true, stdio: ["pipe","pipe","inherit"],
});
const exit = once(child,"exit");
const stop = setTimeout(() => child.kill(), 45000);
async function call(path, body, headers = {}) {
  const raw = body === undefined ? undefined : JSON.stringify(body);
  const req = request({path, socketPath, agent: false, method: raw ? "POST" : "GET",
    headers: {host, "X-Host-Internal": key, origin: "http://" + host,
      ...(raw ? {"Content-Type":"application/json","Content-Length": Buffer.byteLength(raw)} : {}), ...headers}});
  const reply = once(req, "response");
  req.end(raw);
  const [res] = await reply;
  const chunks = [];
  for await (const block of res) chunks.push(block);
  assert.equal(res.statusCode, 200, path);
  const text = Buffer.concat(chunks).toString("utf8");
  return path === "/play" ? text : JSON.parse(text);
}
function capabilities() {
  const result = spawnSync(process.execPath, [join(app,"research.cjs"),"capabilities.get","-"], {
    cwd: app, input: "{}", env: isolated(local), windowsHide: true, encoding: "utf8", timeout: 7000,
  });
  assert.ifError(result.error);
  return JSON.parse(result.stdout);
}
// Exercise the installed host with the Go parent's minimal environment. The
// source-tree Python and local development packages must not be needed.
async function checkSixmax() {
  async function game(tool, input = {}) {
    const { workspaceId, revision, token } = await call("/api/analysis/session");
    const result = await call("/api/analysis/call", {
      tool, input: { workspaceId, expectedRevision: revision, requestId: randomUUID(), ...input },
    }, { "X-Riverline-Session": token });
    assert.equal(result.ok, true, tool + " " + (result.code ?? "failed"));
    return result.data;
  }
  const botId = "sixmax-reference/0.2";
  const opponent = (await game("game_bot_list")).find(item => item.id === botId);
  assert(opponent?.desktop && opponent.available && opponent.tableSizes.includes(6));
  const hand = await game("game_create", {
    players: 6, stackBb: 100, botId, positionMode: "fixed", fixedPosition: 2,
  });
  assert.equal(hand.session.botId, botId);
  assert.equal(hand.session.positions[hand.hero], "UTG");
  assert.equal(hand.actor, hand.hero);
  assert.equal(hand.events.length, 0);
  assert(!hand.trainingRevealed && !hand.revealed.flat().length);
  // Folding first leaves the five simulated opponents to complete the hand.
  const end = await game("game_act", { handId: hand.id, handRevision: hand.revision, kind: "fold" });
  assert(end.complete && end.botDecisions.length > 0);
  assert(end.botDecisions.every(d => d.requested === botId && d.executed === botId));
  assert.equal(end.payoffs.reduce((sum, amount) => sum + amount, 0), 0);
  const reference = await game("game_review_hero_range", { handId: hand.id, decision: 0 });
  assert.equal(reference.status, "unavailable");
  assert.equal(reference.weights, undefined);
  return { botId, decisions: end.botDecisions.length,
    fallbacks: end.botDecisions.filter(d => d.fallback && d.fallback !== "size_capped").length,
    capped: end.botDecisions.filter(d => d.fallback === "size_capped").length,
    reference: reference.status };
}
let sixmax;
try {
  child.stdin.write(JSON.stringify({pipe: id, key, host, dataDirectory: data}) + "\n");
  const [answer] = await Promise.race([once(child.stdout,"data"),exit]);
  assert.equal(String(answer),"ready\n");
  const html = await call("/play");
  const cap = /data-locale-cap="([^"]+)"/.exec(html)?.[1];
  assert(cap);
  const saved = await call("/api/product/ui-locale/v1", {}, {
    "X-AskSolver-Locale-Cap": cap, "X-AskSolver-Ui-Locale":"en", "X-AskSolver-Locale-Mode":"select",
  });
  assert.equal(saved.locale,"en");
  assert.match(await call("/play"), /data-locale-choice="en"/);
  const session = await call("/api/analysis/session");
  assert.equal(session.workspaceId,"AskSolver.DesktopV1");
  const access = body => call("/api/research/access",body,{"X-Riverline-Session":session.token});
  assert.equal((await access({})).scope, "off");
  assert.equal(capabilities().ok, false);
  for (const scope of ["read", "compute", "off"]) {
    assert.equal((await access({scope})).scope, scope);
    const answer = capabilities();
    assert.equal(answer.ok, scope !== "off");
    if (answer.ok) assert.equal(answer.data.permissions, scope);
  }
  sixmax = await checkSixmax();
  await access({scope:"read"});
} finally {
  child.stdin.end("shutdown\n");
  const [status] = await exit;
  clearTimeout(stop);
  assert.equal(status, 0);
}
assert(!existsSync(join(data, "research-v1.json")));
console.log(JSON.stringify({locale:"en", permissions:["off","read","compute","off"], grantRemovedOnExit:true, sixmax}));
