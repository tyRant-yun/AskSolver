import { DesktopResourceError } from "./desktop-platform.ts";

export function uploadLength(header?: string) {
  const bytes = Number(header);
  if (
    !header ||
    !/^[0-9]+$/.test(header) ||
    !Number.isSafeInteger(bytes) ||
    bytes < 24
  )
    throw Error("需要完整文件和明确长度");
  return bytes;
}

// This reference is injected only by the authenticated Go gateway. A
// standalone runtime always reads the request's own Content-Length and body.
export function desktopUpload(header: unknown, length?: string) {
  if (header === undefined) return { size: uploadLength(length) };
  const match =
    typeof header === "string" &&
    /^([0-9a-f]{64}) ([1-9][0-9]{1,15})$/.exec(header);
  if (!match || (length !== undefined && length !== "0"))
    throw Error("需要完整文件和明确长度");
  return { token: match[1], size: uploadLength(match[2]) };
}

export function importBudget(diskBytes: number) {
  // The file is streamed. This is a measured working set reservation for the
  // decoder, not permission to buffer the file or a limit on its length.
  return { minBytes: 80 << 20, maxBytes: 80 << 20, diskBytes };
}

export function assertFits(required: number, available: number) {
  if (required > available)
    throw new DesktopResourceError("disk", required, available);
}

// This route also serves the standalone runtime. Keep its existing string
// error envelope, with only the validated resource identifier and counters.
export function resourceMessage(e: DesktopResourceError) {
  return ["RESOURCE_LIMIT", e.resource, e.required, e.available].join(" ");
}

export async function* importChunks(
  chunks: AsyncIterable<Uint8Array>,
  bytes: number,
  signal?: AbortSignal,
) {
  let remaining = bytes;
  signal?.throwIfAborted();
  for await (const chunk of chunks) {
    signal?.throwIfAborted();
    if (chunk.byteLength > remaining) throw Error("导入文件大小不符");
    remaining -= chunk.byteLength;
    yield chunk;
  }
  signal?.throwIfAborted();
  if (remaining !== 0) throw Error("导入文件不完整");
}
