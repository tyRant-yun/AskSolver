import { once } from "node:events";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve, relative, isAbsolute } from "node:path";
import { startRuntime } from "../runtime/server.ts";
const args = process.argv.slice(2),
  option = (name: string) => args[args.indexOf(name) + 1];
const port = Number(args.includes("--port") ? option("--port") : 5368);
const directory = resolve(
  args.includes("--data")
    ? option("--data")
    : ".artifacts/solver-experience-preview/data",
);
const base = resolve(".artifacts"),
  delta = relative(base, directory);
if (
  !delta ||
  isAbsolute(delta) ||
  delta === ".." ||
  delta.startsWith("../") ||
  delta.startsWith("..\\") ||
  !Number.isInteger(port) ||
  port < 1024 ||
  port > 65535 ||
  port === 5174
)
  throw Error("体验服务须使用.artifacts内独立数据目录和非5174端口");
mkdirSync(directory, { recursive: true });
const runtime = startRuntime({
  directory,
  workspaceId: "local",
  port,
  serve: true,
});
await once(runtime.server, "listening");
const metadata = {
  url: `http://127.0.0.1:${port}/solver/real?new=1`,
  port,
  pid: process.pid,
  directory,
  started: new Date().toISOString(),
  backend: "runtime/server.ts",
  frontendBuild: existsSync("dist/build.json")
    ? JSON.parse(readFileSync("dist/build.json", "utf8"))
    : null,
  stop: `Stop-Process -Id ${process.pid}`,
};
writeFileSync(
  resolve(directory, "../preview.json"),
  JSON.stringify(metadata, null, 2),
);
console.log(JSON.stringify(metadata));
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.on(signal, () => {
    void runtime.close().then(() => process.exit(0));
  });
