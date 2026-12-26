import type { IncomingMessage } from "node:http";
import { request, type RequestOptions } from "node:https";
import type { ConnectionOptions } from "node:tls";
import { pipeTLS, pipeGrant, researchPipe } from "../go-research-pipe.ts";
import type { z } from "zod";

export async function callResearchPipe(config: z.infer<typeof pipeGrant>, body: string) {
  const options: RequestOptions & ConnectionOptions = {
    ...pipeTLS,
    socketPath: researchPipe(config.pipe),
    path: "/api/research",
    method: "POST",
    agent: false,
    signal: AbortSignal.timeout(120_000),
    headers: {
      "Content-Type": "application/json",
      "Content-Length": Buffer.byteLength(body),
      Connection: "close",
    },
    // The sole enabled cipher authenticates the peer with the shared key.
    // There is no DNS name or X.509 certificate on this local pipe.
    checkServerIdentity: () => undefined,
    pskCallback: () => ({ identity: config.scope, psk: Buffer.from(config.token, "hex") }),
  };
  const res = await new Promise<IncomingMessage>((resolve, reject) => {
    request(options, resolve).on("error", reject).end(body);
  });
  if (res.statusCode !== 200) {
    res.destroy();
    throw Error("Research request rejected");
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of res) {
    size += chunk.length;
    if (size > 32 * 1024 * 1024) throw Error("Research reply too large");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
}
