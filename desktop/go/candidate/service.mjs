// Exercise the installed service and CLI in a separate synthetic workspace. No external listener.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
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
  await access({scope:"read"});
} finally {
  child.stdin.end("shutdown\n");
  const [status] = await exit;
  clearTimeout(stop);
  assert.equal(status, 0);
}
assert(!existsSync(join(data, "research-v1.json")));
console.log(JSON.stringify({locale:"en", permissions:["off","read","compute","off"], grantRemovedOnExit:true}));
