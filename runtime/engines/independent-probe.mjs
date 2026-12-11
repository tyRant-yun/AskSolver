import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { independentEnginePath } from "./independent-distribution.mjs";

const exec = promisify(execFile);
const protocol = "riverline-independent-cli/1";
const capabilities = ["bounded-turn-tsv/2", "bounded-flop-tsv/1", "factored-flop-review-tsv/1"];
const alternatingTurn = "alternating-turn-tsv/2";
const boundedRiver = "bounded-river-tsv/2";
const typedRaises = "typed-raise-menus/1";
const supported = [capabilities,[...capabilities,alternatingTurn],
  [...capabilities,alternatingTurn,boundedRiver],
  [...capabilities,alternatingTurn,boundedRiver,typedRaises],
  [...capabilities,alternatingTurn,boundedRiver,typedRaises,"guarded-job-stdin/1"]];
const fail = () => Error("INDEPENDENT_ENGINE_HANDSHAKE_FAILED");

/** Integration probe, not a production launch or job runner. */
export async function probeIndependentEngine(installRoot, pin, signal) {
  signal?.throwIfAborted();
  const file = independentEnginePath(installRoot, pin);
  const response = await exec(file.path, ["--describe"], {
    encoding: "utf8", windowsHide: true, shell: false, timeout: 5_000, maxBuffer: 4_096, signal,
  }).catch((error) => { if (signal?.aborted) throw error; throw fail(); });
  signal?.throwIfAborted();
  try {
    if (response.stderr !== "" || response.stdout.trim().split(/\r?\n/).length !== 1) throw fail();
    const reply = JSON.parse(response.stdout);
    if (Object.keys(reply).sort().join(",") !== "capabilities,protocol,sourceCommit"
        || reply.protocol !== protocol || reply.sourceCommit !== file.sourceCommit
        || !Array.isArray(reply.capabilities)
        || !supported.some(list=>list.length===reply.capabilities.length &&
          list.every((c,i)=>c===reply.capabilities[i]))) throw fail();
    return { ...file, protocol, capabilities: [...reply.capabilities] };
  } catch {
    throw fail();
  }
}
