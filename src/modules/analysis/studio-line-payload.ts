import { z } from "zod";
import { parseStudio, type StudioData } from "./studio-session.ts";
import { restoreTargets } from "./studio-automatic.ts";

// Editor state is local to a saved study. It never enters Solver input,
// a public /1 RangeSnapshot or a practice hand. Exclude unrelated presets,
// anchors and settings from other scenarios.
export const storedLineSchema = z.strictObject({
  codec: z.literal("gzip/1"),
  packed: z.string().min(1).max(100000),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
});
type StoredLine = z.infer<typeof storedLineSchema>;
const maximum = 768 * 1024;
async function digest(identity: string, packed: string) {
  const bytes = new TextEncoder().encode(identity + "\n" + packed);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}
export async function packLine(
  line: StudioData,
  identity: string,
): Promise<StoredLine> {
  const value = JSON.stringify({ ...line, profiles: undefined, anchors: {} });
  const bytes = new TextEncoder().encode(value);
  if (bytes.length > maximum) throw Error("range-snapshot-size");
  const zipped = new Blob([bytes])
    .stream()
    .pipeThrough(new CompressionStream("gzip"));
  const compressed = new Uint8Array(await new Response(zipped).arrayBuffer());
  if (compressed.length > 75000) throw Error("range-snapshot-size");
  let ascii = "";
  for (const byte of compressed) ascii += String.fromCharCode(byte);
  const packed = btoa(ascii);
  return { codec: "gzip/1", packed, digest: await digest(identity, packed) };
}
export async function unpackLine(saved: StoredLine, identity: string) {
  if (saved.digest !== (await digest(identity, saved.packed)))
    throw Error("range-favorite-modified");
  const bytes = Uint8Array.from(atob(saved.packed), (s) => s.charCodeAt(0));
  const stream = new Blob([bytes])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"))
    .getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let text = "",
    total = 0;
  while (true) {
    const { done, value } = await stream.read();
    if (done) break;
    total += value.byteLength;
    if (total > maximum) {
      await stream.cancel();
      throw Error("range-snapshot-size");
    }
    text += decoder.decode(value, { stream: true });
  }
  return restoreTargets(parseStudio(text + decoder.decode()));
}
