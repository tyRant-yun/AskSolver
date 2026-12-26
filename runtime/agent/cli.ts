import { text } from "node:stream/consumers";
import type { ResearchReply } from "../../contracts/research.ts";

function output(reply: ResearchReply) {
  console.log(JSON.stringify(reply));
  if (!reply.ok) process.exitCode = 1;
}

async function main([command, arg, ...extra]: string[]) {
  if (!command || ["help", "--help", "-h"].includes(command)) {
    console.log(
      [
        "AskSolver 本机研究客户端",
        "  list tools             列出当前授权可用的操作和输入格式",
        "  <操作名称> [JSON|-]    省略输入时使用 {}，仅 - 从标准输入读取",
        "  mcp                    启动 MCP stdio 服务",
        "例如 node.exe research.cjs study.list '{\"limit\":5}'",
        "请先在工作台开启只读授权。求解另需手动授权计算，提交后断开请先查作业。",
      ].join("\n"),
    );
    return;
  }
  if (
    extra.length ||
    (command === "list" && arg !== "tools") ||
    (command === "mcp" && arg !== undefined)
  ) {
    output({ ok: false, code: "USAGE", message: "请运行 help 查看用法" });
    return;
  }
  if (command === "mcp") {
    const { serveResearch } = await import("./mcp.ts");
    await serveResearch();
    return;
  }
  const { callResearch, researchTools } = await import("./client.ts");
  if (command === "list") {
    output({ ok: true, data: { tools: await researchTools() } });
    return;
  }
  let raw: unknown;
  try {
    const json = arg === "-" ? await text(process.stdin) : arg;
    raw = JSON.parse(json?.trim() || "{}");
  } catch {
    output({
      ok: false,
      code: "INVALID_JSON",
      message: "输入必须是一个 JSON 对象",
    });
    return;
  }
  output(await callResearch(command, raw));
}
main(process.argv.slice(2)).catch(() => {
  if (process.argv[2] === "mcp") {
    console.error("无法启动本机研究 MCP 服务");
    process.exitCode = 1;
  } else {
    output({
      ok: false,
      code: "CLIENT_ERROR",
      message: "请检查桌面研究授权和客户端配置",
    });
  }
});
