import {
  existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { z } from "zod";
import type { IndependentProductConfig } from "./engines/independent-product-backend.ts";
import { probeIndependentEngine } from "./engines/independent-probe.mjs";
import { bindParallelCpu, bindPinnedPair } from "./engines/native-distribution.ts";
import { createHash } from "node:crypto";

const stateMarker = "independent-review-workspace.json";
const hex = (length: number) =>
  z.string().length(length).regex(/^[a-f0-9]+$/);
const launchSchema = z.object({
  schema: z.enum(["riverline-independent-review-launch/1", "riverline-parallel-launch/1"]),
  profile: z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/),
  installRoot: z.string(),
  pin: z.object({ sourceCommit: hex(40), manifestSha256: hex(64) }).strict(),
}).strict();
type IndependentProductLaunch = {
  independentProduct?: IndependentProductConfig;
  parallelProduct?: true;
  directory: string;
  workspaceId: string;
};
const failure = (reason: string) => Error("INDEPENDENT_PRODUCT_LAUNCH: " + reason);

function samePath(a: string, b: string) {
  return process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
}
function canonicalLocal(path: string, label: string): string {
  if (!isAbsolute(path) || path.startsWith(sep + sep) || path.startsWith("//")) {
    throw failure(label + " must be an absolute local path");
  }
  const real = realpathSync(path);
  if (!samePath(resolve(path), real)) throw failure(label + " cannot link to another path");
  return real;
}
function inside(root: string, path: string): boolean {
  const child = relative(root, path);
  return !child || (!isAbsolute(child) && child !== ".." && !child.startsWith(".." + sep));
}
function readLocalJson(file: string): unknown {
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size < 1 || stat.size > 8_192) {
    throw failure("expected a small regular launch or workspace file");
  }
  const bytes = readFileSync(file);
  if (bytes.length !== stat.size) throw failure("launch or workspace file changed");
  return JSON.parse(bytes.toString("utf8"));
}

/** An explicitly supplied local launcher is the trust boundary; never derive its pin from solver files. */
export async function readIndependentProductLaunch(args: readonly string[], candidate = false): Promise<IndependentProductLaunch | undefined> {
  const prefix = "--independent-product";
  const expectedFlag = "--independent-product-config";
  const markers = args.flatMap((arg, i) => arg.startsWith(prefix) ? [i] : []);
  if (!markers.length) return;
  const index = markers[0], input = args[index + 1];
  if (markers.length !== 1 || args[index] !== expectedFlag || !input || input.startsWith("--")) {
    throw failure("provide exactly one " + expectedFlag + " followed by an absolute JSON file");
  }
  const configPath = canonicalLocal(input,"launch config");
  const parsed = launchSchema.safeParse(readLocalJson(configPath));
  if (!parsed.success) throw failure("invalid launch config schema");
  const { profile, pin } = parsed.data;
  const installRoot = canonicalLocal(parsed.data.installRoot,"install root");
  // Never let an unaccepted CPU open the release journal, even with an
  // identical profile. A rebuilt binary also gets a fresh comparison journal.
  const workspaceId = "independent-original-hu-" + (candidate
    ? "candidate-" + createHash("sha256").update(JSON.stringify([profile,pin.sourceCommit,pin.manifestSha256])).digest("hex").slice(0,28)
    : profile);
  const directory = join(dirname(configPath),workspaceId);
  if (inside(installRoot,configPath) || inside(installRoot,directory) || inside(directory,installRoot)) {
    throw failure("the trust file, dedicated workspace and native payload must be separate");
  }
  // Fail before opening a workspace or starting HTTP if identity or native handshake does not match.
  const parallel = parsed.data.schema === "riverline-parallel-launch/1";
  if (parallel) (candidate ? bindPinnedPair : bindParallelCpu)(installRoot, pin);
  else {
    const engine=await probeIndependentEngine(installRoot,pin);
    if(!engine.capabilities.includes("guarded-job-stdin/1")) throw failure("missing framed CPU capability");
  }
  const identity = JSON.stringify({ schema:"riverline-independent-review-workspace/1",workspaceId,
    ...(candidate ? { profile, backend: parsed.data.schema, sourceCommit:pin.sourceCommit, manifestSha256:pin.manifestSha256 } : {}) });
  const marker = join(directory,stateMarker);
  if (!existsSync(directory)) {
    mkdirSync(directory);
    writeFileSync(marker,identity,{ flag:"wx",encoding:"utf8" });
  } else {
    canonicalLocal(directory,"review workspace");
    if (!existsSync(marker) || JSON.stringify(readLocalJson(canonicalLocal(marker,"review marker"))) !== identity) {
      throw failure("refusing to open an unmarked or incompatible review workspace");
    }
  }
  return parallel ? { parallelProduct:true, directory,workspaceId } :
    { independentProduct:{ installRoot,pin },directory,workspaceId };
}
