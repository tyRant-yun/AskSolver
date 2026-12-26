// Stage the reviewed research module before generating the product inventory.
// Read committed blobs, never the Core working tree. Do not mutate Compact.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import pin from "../contracts/solver/paired-lock-engine.json" with { type: "json" };
import compact from "../contracts/solver/compact-worker.json" with { type: "json" };
import resident from "../contracts/solver/resident-worker.json" with { type: "json" };

if (process.argv.length !== 4)
  throw Error("Usage: node scripts/stage-node-lock.mjs CORE_REPO FRESH_CANDIDATE_PAYLOAD");
const [core, root] = process.argv.slice(2).map(p => resolve(p));
if (!lstatSync(root).isDirectory() || realpathSync.native(root).toLowerCase() !== root.toLowerCase())
  throw Error("Candidate must be a plain directory");
const hash = buf => createHash("sha256").update(buf).digest("hex");
const manifest = readFileSync(join(root, "compact", "manifest.json"));
if (hash(manifest) !== pin.compactManifestSha256)
  throw Error("Candidate needs the reviewed Compact manifest");
if (pin.sourceCommit !== pin.baseCommit || pin.sourceCommit !== compact.sourceCommit ||
    pin.sourceCommit !== resident.mainlineWorkerSource || pin.sourceCommit !== JSON.parse(manifest).sourceCommit)
  throw Error("NodeLock, Compact and Resident must use the same reviewed Core commit");
const git = (...args) => execFileSync("git",
  ["-c", "safe.directory=" + core.replaceAll("\\", "/"), "-C", core, ...args],
  { windowsHide: true, maxBuffer: 256 * 1024 });
const sources = git("ls-tree", "--name-only", pin.sourceCommit + ":node_lock")
  .toString("utf8").trim().split("\n").filter(name => name.endsWith(".py")).sort();
if (JSON.stringify(sources) !== JSON.stringify(Object.keys(pin.modules).sort()))
  throw Error("Incomplete NodeLock module inventory");
const files = Object.entries(pin.modules).map(([name, sha]) => {
  if (!/^[a-z_]+\.py$/.test(name)) throw Error("Unexpected module name");
  const data = git("cat-file", "blob", pin.sourceCommit + ":node_lock/" + name);
  if (hash(data) !== sha) throw Error("Unverified Core module " + name);
  return [name, data];
});
const dest = join(root, "paired-core");
mkdirSync(dest);
mkdirSync(join(dest, "node_lock"));
for (const [name, data] of files) {
  const file = join(dest, "node_lock", name);
  writeFileSync(file, data, { flag: "wx", flush: true });
  if (hash(readFileSync(file)) !== pin.modules[name]) throw Error("Incorrect copy " + name);
}
console.log(JSON.stringify({ version: pin.version, sourceCommit: pin.sourceCommit, compactManifestSha256: pin.compactManifestSha256, modules: files.length }));
