import { join, resolve } from "node:path";
import { spawn } from "node:child_process";
import { inspectAgentDevTraces } from "../runtime/research/dev-trace.ts";

const [action, workspace, ...extra] = process.argv.slice(2);
if (
  !["status", "clear", "open"].includes(action) ||
  !workspace ||
  extra.length
) {
  console.error(
    "Usage: node --import tsx scripts/agent-dev-traces.mjs status|clear|open <workspace-directory>",
  );
  process.exitCode = 2;
} else {
  const result = inspectAgentDevTraces(resolve(workspace), action === "clear");
  console.log(JSON.stringify(result, null, 2));
  if (action === "open" && result.available) {
    if (process.platform === "win32") {
      const child = spawn(
        join(process.env.SystemRoot ?? "C:\\Windows", "explorer.exe"),
        [result.directory],
        { stdio: "ignore", detached: true },
      );
      child.on("error", () => {
        console.error(
          "Could not open the local trace folder; use the printed path.",
        );
        process.exitCode = 1;
      });
      child.unref();
    }
  }
  if (result.failed) process.exitCode = 1;
}
