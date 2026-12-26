import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { callResearch, researchTools } from "./client.ts";

export async function serveResearch() {
  const server = new Server(
    { name: "asksolver-research", version: "1.0.0" },
    { capabilities: { tools: {} } },
  );
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: (await researchTools()).map((tool) => ({
      ...tool,
      name: tool.name.replace(".", "_"),
    })),
  }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const reply = await callResearch(
      params.name.replace("_", "."),
      params.arguments ?? {},
    );
    const json = JSON.stringify(reply);
    const text =
      !reply.ok || json.length <= 1200
        ? json
        : params.name + " completed. Full result in structuredContent.data.";
    return {
      isError: !reply.ok,
      structuredContent: reply,
      content: [{ type: "text" as const, text }],
    };
  });
  await server.connect(new StdioServerTransport());
}
