import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { randomUUID } from "node:crypto";
import { workerCli } from "./resident-adapter.ts";

// The worker rehashes once and holds an immutable Windows file handle. Only
// one request can be outstanding; never match a late response to a new path.
export function residentReader(
  install: { python: string; worker: string },
  archive: string,
  manifest: string,
  protocol: string,
) {
  const child = spawn(
    install.python,
    [
      ...workerCli(install.worker),
      "serve",
      archive,
      "--manifest",
      manifest,
    ],
    { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] },
  );
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  let pending: ((reply?: string) => void) | undefined;
  let closed = false;
  let idle: NodeJS.Timeout | undefined;
  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(idle);
    pending?.();
    lines.close();
    child.kill();
  }
  lines.on("line", (s) => (pending ? pending(s) : close()));
  lines.once("close", close);
  for (const stream of [child, child.stdin, child.stdout])
    stream.on("error", close);
  function receive(id?: string) {
    return new Promise<Record<string, unknown>>((resolve, reject) => {
      if (closed || pending) return reject(Error("CUDA_REOPEN_FAILED"));
      clearTimeout(idle);
      const timeout = setTimeout(close, 60000);
      pending = (line) => {
        clearTimeout(timeout);
        pending = undefined;
        try {
          const value = JSON.parse(line ?? "");
          if (
            value.protocol !== protocol ||
            !value.ok ||
            (id
              ? value.id !== id
              : value.event !== "ready" || value.manifestSha256 !== manifest)
          )
            throw Error();
          idle = setTimeout(close, 60000).unref();
          resolve(value);
        } catch {
          close();
          reject(
            Error(id ? "CUDA_QUERY_BINDING_FAILED" : "CUDA_REOPEN_FAILED"),
          );
        }
      };
    });
  }
  return {
    archive,
    manifest,
    close,
    get closed() {
      return closed;
    },
    ready: receive(),
    async read(path: unknown[], start: number) {
      const id = randomUUID(),
        reply = receive(id);
      if (!closed)
        child.stdin.write(JSON.stringify({ id, path, start }) + "\n");
      return (await reply).page;
    },
  };
}
