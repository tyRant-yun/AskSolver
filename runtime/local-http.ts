import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { Socket } from "node:net";

export function localHttp(
  handle: (req: IncomingMessage, res: ServerResponse) => Promise<void>,
  dispose: () => Promise<void>,
) {
  const fresh = new Set<Socket>();
  const pending = new Set<Promise<void>>();
  let closing = false;

  const server = createServer((req, res) => {
    fresh.delete(req.socket);
    // A slow response can become idle after server.close() checked keep-alives.
    res.once("finish", () => {
      if (closing) server.closeIdleConnections();
    });
    const task = handle(req, res);
    pending.add(task);
    void task.then(
      () => pending.delete(task),
      () => {
        pending.delete(task);
        res.destroy();
      },
    );
  });
  server.on("connection", (socket) => {
    fresh.add(socket);
    socket.once("close", () => fresh.delete(socket));
  });

  // A disconnected client may leave a catalog commit or cancellation in progress.
  const stopped = new Promise<void>((resolve, reject) => {
    server.once("close", () => {
      Promise.allSettled(pending).then(dispose).then(resolve, reject);
    });
  });
  function close() {
    if (!closing) {
      closing = true;
      server.close();
      // Undici may preconnect after abort. Preserve even partial HTTP requests.
      for (const socket of fresh) {
        if (socket.bytesRead === 0) socket.destroy();
      }
    }
    return stopped;
  }
  return { server, close };
}
