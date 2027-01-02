import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import {
  agentConfig,
  agentEndpoint,
  type AgentConfig,
} from "../../contracts/research-agent.ts";
import { profileList, profileName } from "../../contracts/agent-profiles.ts";
import { localHarness, localInstance } from "./local-harness.ts";
import {
  providerEndpoint,
  providerRequest,
  readProvider,
} from "./provider-transport.ts";
import {cacheBreakdown} from "../../contracts/research-pricing.ts";
import { reasoningBudget } from "../../contracts/provider-reasoning.ts";

const command = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("list") }),
  z.strictObject({ action: z.literal("test"), config: agentConfig }),
  z.strictObject({ action: z.literal("test-tools"), config: agentConfig }),
  z.strictObject({
    action: z.literal("save"),
    id: z.uuid().optional(),
    name: profileName,
    config: agentConfig,
  }),
  z.strictObject({ action: z.literal("delete"), id: z.uuid() }),
]);
const vault = z
  .strictObject({
    version: z.literal(1),
    defaultId: z.uuid().nullable(),
    items: z
      .array(
        z.strictObject({
          id: z.uuid(),
          name: profileName,
          config: agentConfig.refine((c) => c.profileId === undefined),
        }),
      )
      .max(32),
  })
  .refine(({ items, defaultId }) => {
    const ids = new Set(items.map((p) => p.id));
    return ids.size === items.length && (!defaultId || ids.has(defaultId));
  });
type Vault = z.infer<typeof vault>;
const available = process.platform === "win32";
const limit = 1024 * 1024;
const unavailable = "当前系统仅支持临时使用，无法保存或读取 Windows 密钥。";
const invalid = "请检查模型名、API Key 和完整接口地址。";
const stale = "配置已更改或不存在，请重新加载模型设置。";

// PowerShell is only a bridge to the built-in .NET DPAPI implementation.
// Neither program arguments nor script text contain any user data. Both input
// and output use binary pipes, bypassing console encodings and shell expansion.
function dpapi(operation: "Protect" | "Unprotect", bytes: Buffer) {
  const system = join(process.env.SystemRoot ?? "C:\\Windows", "System32");
  const home = join(system, "WindowsPowerShell", "v1.0");
  const script = [
    "$ErrorActionPreference='Stop'",
    "Add-Type -AssemblyName System.Security",
    "$stream=[IO.MemoryStream]::new()",
    "[Console]::OpenStandardInput().CopyTo($stream)",
    "$entropy=[Text.Encoding]::UTF8.GetBytes('Riverline/AI/profiles/v1')",
    "$scope=[Security.Cryptography.DataProtectionScope]::CurrentUser",
    "$result=[Security.Cryptography.ProtectedData]::" +
      operation +
      "($stream.ToArray(),$entropy,$scope)",
    "[Console]::OpenStandardOutput().Write($result,0,$result.Length)",
  ].join(";");
  return new Promise<Buffer>((resolve, reject) => {
    const fail = () => reject(Error("Windows 无法保护或解锁配置。"));
    const child = execFile(
      join(home, "powershell.exe"),
      ["-NoProfile", "-NonInteractive", "-Command", script],
      {
        windowsHide: true,
        timeout: 10000,
        encoding: "buffer",
        maxBuffer: limit,
        env: { ...process.env, PSModulePath: join(home, "Modules") },
      },
      (error, output) => (error || !output.length ? fail() : resolve(output)),
    );
    child.stdin!.on("error", fail).end(bytes);
  });
}

function summary(data: Vault) {
  return profileList.parse({
    available,
    defaultId: data.defaultId,
    items: data.items.map(({ id, name, config }) => ({
      id,
      name,
      provider: config.provider,
      model: config.model,
      endpoint: config.endpoint,
      reasoning: config.reasoning,
      researchBudget: config.researchBudget,
      ...(config.researchMode && { researchMode: config.researchMode }),
      maxOutputTokens: config.maxOutputTokens,
      maxModelRequests: config.maxModelRequests,
      maxToolRounds: config.maxToolRounds,
      ...(config.prices&&{prices:config.prices}),
      ...(config.compatibleStream&&{compatibleStream:config.compatibleStream}),
      hasKey: !!config.key,
    })),
  });
}

function unlock(config: AgentConfig, data: Vault): AgentConfig {
  if (!config.profileId) return config;
  const saved = data.items.find((p) => p.id === config.profileId);
  if (!saved) throw Error(stale);
  if (
    config.key ||
    config.provider !== saved.config.provider ||
    agentEndpoint(config) !== agentEndpoint(saved.config)
  )
    throw Error("保存的密钥仅可用于原服务商和完整接口地址。");
  const {
    grant: _savedGrant,
    prices: _rates,
    compatibleStream: _stream,
    reasoning: _old,
    researchBudget: _budget,
    researchMode: _mode,
    maxOutputTokens: _output,
    maxModelRequests: _requests,
    maxToolRounds: _rounds,
    ...credential
  } = saved.config;
  return agentConfig.parse({
    ...credential,
    ...(config.grant && {grant:config.grant}),
    ...(config.researchMode && { researchMode: config.researchMode }),
    ...(config.prices&&{prices:config.prices}),
    ...(config.compatibleStream&&{compatibleStream:config.compatibleStream}),
    model: config.model,
    ...(config.reasoning === undefined ? {} : { reasoning: config.reasoning }),
    ...(config.maxOutputTokens === undefined ? {} : { maxOutputTokens: config.maxOutputTokens }),
    ...(config.maxModelRequests === undefined ? {} : { maxModelRequests: config.maxModelRequests }),
    ...(config.maxToolRounds === undefined ? {} : { maxToolRounds: config.maxToolRounds }),
    ...(config.researchBudget === undefined
      ? {}
      : { researchBudget: config.researchBudget }),
  });
}

async function testConnection(config: AgentConfig, tools=false) {
  try {
    const response = await fetch(providerEndpoint(config), {
      method: "POST",
      signal: AbortSignal.timeout(reasoningBudget(config, true).requestMs),
      redirect: "error",
      headers: {
        "Content-Type": "application/json",
        ...(config.key ? { Authorization: "Bearer " + config.key } : {}),
      },
      body: JSON.stringify(
        providerRequest(
          config,
          [{ role: "user", content: tools?"Call coach_probe once with an empty JSON object.":"Reply OK." }],
          tools?[{type:"function",function:{name:"coach_probe",description:"Empty capability probe. No execution.",
            parameters:{type:"object",properties:{},additionalProperties:false}}}]:undefined,
          true,
          tools||config.compatibleStream?{stream:config.provider!=="compatible"||!!config.compatibleStream,
            outputTokens:reasoningBudget(config,true).outputTokens,final:false}:undefined,
        ),
      ),
    });
    const message = await readProvider(response, config);
    if(tools){
      // Validate only the fixed no-argument call. No dispatch and no follow-up.
      const calls=message.tool_calls??[];
      if(!message.content?.trim()&&!calls.length)throw Error();
      let tool=false;
      if(calls.length===1&&calls[0].function.name==="coach_probe"){
        try{tool=z.strictObject({}).safeParse(JSON.parse(calls[0].function.arguments)).success;}catch{}
      }
      return {connected:true,observed:{stream:!!response.headers.get("content-type")?.includes("text/event-stream"),
        usage:message.usage?.input!=null&&message.usage.completion!=null,cache:!!cacheBreakdown(message.usage),tool}};
    }
    if (!message.content?.trim()) throw Error();
    return { connected: true };
  } catch {
    // Neither the response nor fetch diagnostics belong in the UI or log.
    throw Error("连接测试失败，请检查模型、密钥、服务地址和网络。");
  }
}

export function profiles(directory: string) {
  const home = join(directory, "AI");
  const file = join(home, "profiles.dpapi");
  async function read(): Promise<Vault> {
    if (!available) throw Error(unavailable);
    try {
      const info = await stat(file);
      if (!info.isFile() || info.size > limit) throw Error();
      const raw = await dpapi("Unprotect", await readFile(file));
      return vault.parse(JSON.parse(raw.toString("utf8")));
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT")
        return { version: 1, defaultId: null, items: [] };
      throw Error("本机配置无法解锁或已损坏。原文件已保留，可临时使用。");
    }
  }

  async function write(data: Vault) {
    const tmp = file + "." + randomUUID() + ".tmp";
    try {
      if (!data.items.length) {
        await rm(file);
        return;
      }
      // Encrypt the complete record, binding credentials to their exact
      // destinations and preventing plaintext metadata from being retargeted.
      const encrypted = await dpapi(
        "Protect",
        Buffer.from(JSON.stringify(data)),
      );
      await mkdir(home, { recursive: true });
      try {
        await writeFile(tmp, encrypted, {
          flag: "wx",
          mode: 0o600,
          flush: true,
        });
        await rename(tmp, file);
      } finally {
        await rm(tmp, { force: true });
      }
    } catch {
      throw Error("本机配置未更新，请检查 Windows 数据保护服务和目录权限。");
    }
  }

  async function resolve(config: AgentConfig) {
    const input = agentConfig.safeParse(config);
    if (!input.success) throw Error(invalid);
    localHarness(input.data);
    return input.data.profileId ? unlock(input.data, await read()) : input.data;
  }

  // Serialize the full read-modify-write across windows of this desktop.
  // Each update rotates its ID so stale drafts cannot replace a newer key.
  let pending = Promise.resolve();
  async function control(raw: unknown) {
    const parsed = command.safeParse(raw);
    if (!parsed.success) throw Error(invalid);
    const q = parsed.data;
    if (q.action === "test"||q.action==="test-tools") return testConnection(await resolve(q.config),q.action==="test-tools");
    if (localInstance()) {
      if (q.action === "list") return {available:false,defaultId:null,items:[]};
      throw Error("隔离实例不允许使用已保存的凭据。");
    }
    if (q.action === "list") {
      if (!available) return { available, defaultId: null, items: [] };
      await pending;
      return summary(await read());
    }
    const change = pending.then(async () => {
      const data = await read();
      const index = data.items.findIndex((p) => p.id === q.id);
      if (q.id && index < 0) throw Error(stale);
      if (q.action === "delete") {
        data.items.splice(index, 1);
        if (data.defaultId === q.id) data.defaultId = null;
      } else {
        if (q.config.profileId && q.config.profileId !== q.id)
          throw Error(stale);
        const {grant:_scope,...config} = unlock(q.config, data);
        if (
          config.key &&
          [q.name, config.model, config.endpoint ?? ""].some(
            (field) =>
              field === config.key ||
              (config.key.length >= 8 && field.includes(config.key)),
          )
        )
          throw Error("配置名称、模型和接口地址不能包含密钥。");
        if (index < 0 && data.items.length >= 32)
          throw Error("最多保存 32 份配置，请先删除不用的配置。");
        const item = { id: randomUUID(), name: q.name, config };
        if (index < 0) data.items.push(item);
        else data.items[index] = item;
        data.defaultId = item.id;
      }
      const result = summary(data);
      await write(data);
      return result;
    });
    pending = change.then(
      () => undefined,
      () => undefined,
    );
    return change;
  }
  return { control, resolve };
}
