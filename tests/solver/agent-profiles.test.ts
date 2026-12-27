import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { profileList } from "../../contracts/agent-profiles.ts";
import type { AgentConfig } from "../../contracts/research-agent.ts";
import {agentConfigFromSavedProfile} from "../../src/modules/analysis/agent-profile-selection.ts";
import { profiles } from "../../runtime/research/profiles.ts";

const config: AgentConfig = {
  provider: "compatible",
  endpoint: "http://127.0.0.1:9123/team/chat/completions",
  model: "synthetic-model",
  key: "synthetic-test-only-42",
};
const save = { action: "save", name: "本机测试", config };
const list = { action: "list" };

async function temporaryDirectory(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), "riverline-profiles-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test("temporary use and the connection probe never persist or echo credentials", async (t) => {
  const dir = await temporaryDirectory(t);
  const store = profiles(dir);
  assert.deepEqual(await store.resolve(config), config);
  const requests: Request[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    requests.push(new Request(url, init));
    if (requests.length === 1)
      return Response.json({ choices: [{ message: { content: config.key } }] });
    return new Response(config.key, { status: 401 });
  });
  const probe = { action: "test", config };
  assert.deepEqual(await store.control(probe), { connected: true });
  const [request] = requests;
  assert.equal(request.url, config.endpoint);
  assert.equal(request.redirect, "error");
  assert.equal(request.headers.get("authorization"), "Bearer " + config.key);
  assert.deepEqual(await request.json(), {
    model: config.model,
    messages: [{ role: "user", content: "Reply OK." }],
    max_tokens: 128,
  });
  await assert.rejects(store.control(probe), {
    message: "连接测试失败，请检查模型、密钥、服务地址和网络。",
  });
  await assert.rejects(
    store.control({
      ...save,
      config: {
        ...config,
        endpoint: "http://outside.invalid/chat/completions",
      },
    }),
  );
  if (process.platform !== "win32") {
    assert.deepEqual(await store.control(list), {
      available: false,
      defaultId: null,
      items: [],
    });
    await assert.rejects(store.control(save), /仅支持临时使用/);
  }
  assert.deepEqual(await readdir(dir), []);
});

if (process.platform === "win32") {
  test("Windows DPAPI survives restart, binds the full URL, and invalidates old and deleted references", async (t) => {
    const dir = await temporaryDirectory(t);
    const first = profileList.parse(await profiles(dir).control(save));
    assert(first.available && first.defaultId);
    assert.equal(first.items[0].hasKey, true);
    assert(!JSON.stringify(first).includes(config.key));
    const home = join(dir, "AI");
    assert.deepEqual(await readdir(home), ["profiles.dpapi"]);
    const bytes = await readFile(join(home, "profiles.dpapi"));
    for (const value of [config.key, config.model, config.endpoint!]) {
      assert(!bytes.includes(value));
      assert(!bytes.includes(Buffer.from(value, "utf16le")));
    }

    const restarted = profiles(dir);
    const read = async () =>
      profileList.parse(await profiles(dir).control(list));
    assert.deepEqual(await read(), first);
    const ref = { ...config, key: "", profileId: first.defaultId };
    assert.deepEqual(await restarted.resolve(ref), config);
    const redirected = {
      ...ref,
      endpoint: "http://127.0.0.1:9123/other/chat/completions",
    };
    await assert.rejects(restarted.resolve(redirected), /完整接口地址/);
    await assert.rejects(
      restarted.control({ ...save, config: redirected, id: first.defaultId }),
      /完整接口地址/,
    );
    await assert.rejects(restarted.resolve({ ...ref, key: "override" }));

    const second = profileList.parse(
      await restarted.control({
        ...save,
        name: "第二份",
        config: { ...config, key: "synthetic-second", compatibleStream:"events-usage", prices:{currency:"USD",input:2.5,cached:0.08,output:15},grant:{read:"library",plans:true} },
      }),
    );
    assert(second.defaultId && second.defaultId !== first.defaultId);
    assert.equal(second.items.length, 2);
    const saved=agentConfigFromSavedProfile(second.items.find(i=>i.id===second.defaultId)!);
    assert.equal(saved.compatibleStream,"events-usage");
    assert.deepEqual(saved.prices,{currency:"USD",input:2.5,cached:0.08,output:15});
    assert.equal(saved.grant,undefined);
    assert.equal(saved.key,"");
    const selected=await profiles(dir).resolve(saved);
    assert.deepEqual(selected.prices,saved.prices);
    assert.equal(selected.grant,undefined);
    const switched=await profiles(dir).resolve({...saved,model:"other",prices:undefined,compatibleStream:undefined});
    assert.equal(switched.prices,undefined);
    assert.equal(switched.compatibleStream,undefined);
    assert.equal((await read()).defaultId, second.defaultId);
    assert.equal((await restarted.resolve(ref)).key, config.key);
    const update = {
      ...save,
      config: { ...ref, model: "changed" },
      id: first.defaultId,
    };
    const updated = profileList.parse(await restarted.control(update));
    assert(updated.defaultId && updated.defaultId !== first.defaultId);
    assert.equal(updated.items.length, 2);
    await assert.rejects(restarted.resolve(ref), /不存在/);
    await assert.rejects(restarted.control(update), /不存在/);
    const changed = { ...update.config, profileId: updated.defaultId };
    assert.equal((await profiles(dir).resolve(changed)).key, config.key);
    await restarted.control({ action: "delete", id: updated.defaultId });
    await assert.rejects(restarted.resolve(changed), /不存在/);
    assert.equal((await read()).defaultId, null);
    await restarted.control({ action: "delete", id: second.defaultId });
    assert.deepEqual(await readdir(home), []);
  });

  test("damaged Windows profiles fail closed, preserve the original, and permit temporary use", async (t) => {
    const dir = await temporaryDirectory(t);
    const first = profileList.parse(await profiles(dir).control(save));
    assert(first.defaultId);
    const file = join(dir, "AI", "profiles.dpapi");
    const bytes = await readFile(file);
    bytes[bytes.length - 1] ^= 1;
    await writeFile(file, bytes);
    const restarted = profiles(dir);
    const ref = { ...config, profileId: first.defaultId, key: "" };
    await assert.rejects(restarted.control(list), /已损坏/);
    await assert.rejects(restarted.resolve(ref), /已损坏/);
    await assert.rejects(restarted.control(save), /已损坏/);
    assert.deepEqual(await restarted.resolve(config), config);
    assert.deepEqual(await readFile(file), bytes);
  });
}

test("selected reasoning is saved and reloaded; probes use selected API, without exposing credentials", async (t) => {
  const dir = await temporaryDirectory(t);
  const service = profiles(dir);
  const official: AgentConfig = {
    provider: "openai",
    model: "gpt-6.3-astra",
    key: "synthetic-openai-key",
    reasoning: "high",
    maxOutputTokens: 16384,
    maxModelRequests: 16,
    maxToolRounds: 10,
  };
  const requests: Request[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    requests.push(new Request(url, init));
    return Response.json({
      status: "completed",
      output: [
        {
          type: "message",
          role: "assistant",
          content: [{ type: "output_text", text: "OK" }],
        },
      ],
    });
  });
  assert.deepEqual(
    await service.control({ action: "test", config: official }),
    { connected: true },
  );
  assert.equal(requests[0].url, "https://api.openai.com/v1/responses");
  const body = await requests[0].json();
  assert.deepEqual(body.reasoning, { effort: "high" });
  assert.equal(body.store, false);
  assert.equal(body.max_output_tokens, 2048);
  assert.equal(body.tools, undefined);
  assert(!JSON.stringify(body).includes(official.key));
  if (process.platform !== "win32") return;
  const saved = profileList.parse(
    await service.control({
      action: "save",
      name: "reasoning",
      config: official,
    }),
  );
  const item = saved.items[0];
  assert.equal(item.reasoning, "high");
  assert.equal(item.maxOutputTokens,16384);
  assert.equal(item.maxModelRequests,16);
  assert.equal(item.maxToolRounds,10);
  assert(!JSON.stringify(saved).includes(official.key));
  const restarted = profiles(dir);
  const ref = { ...official, key: "", profileId: item.id };
  assert.deepEqual(await restarted.resolve(ref), official);
  assert.equal((await restarted.resolve({...ref,maxOutputTokens:8192})).maxOutputTokens,8192);
  assert.equal((await restarted.resolve({...ref,maxOutputTokens:undefined})).maxOutputTokens,undefined);
  await restarted.control({
    action: "test",
    config: { ...ref, reasoning: "low" },
  });
  assert.deepEqual((await requests[1].json()).reasoning, { effort: "low" });
  const updated = profileList.parse(
    await restarted.control({
      action: "save",
      id: item.id,
      name: "reasoning",
      config: { ...ref, reasoning: "low" },
    }),
  );
  assert.equal(updated.items[0].reasoning, "low");
});
