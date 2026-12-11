import { createHash } from "node:crypto";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";

const payloadName = "riverline-independent.exe";
const manifestName = "independent-solver-manifest.json";
const schema = "riverline-independent-distribution/1";
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const hex = (value, length) => typeof value === "string" && value.length === length && /^[0-9a-f]+$/.test(value);
const keys = (value, expected) => value && typeof value === "object" && !Array.isArray(value)
  && Object.keys(value).sort().join(",") === expected.slice().sort().join(",");

function samePath(a, b) {
  return process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
}
function checkedFile(root, name, max) {
  const file = join(root, name);
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size <= 0 || stat.size > max
      || !samePath(realpathSync(file), file)) throw Error("file");
  const bytes = readFileSync(file);
  if (bytes.length !== stat.size) throw Error("size changed");
  return { file, bytes };
}

/**
 * Opt-in integration boundary only. Call from the future packaged runtime with
 * a trusted build-time pin, never a pin read from this directory or the request.
 * Call immediately before spawn from an installer-owned, non-writable folder.
 * This is file identity, not a native job handshake, signature or installer proof.
 * There is no environment or legacy lookup; missing/mismatched files throw.
 */
export function independentEnginePath(installRoot, pin) {
  try {
    if (!keys(pin, ["sourceCommit", "manifestSha256"]) || !hex(pin.sourceCommit, 40)
        || !hex(pin.manifestSha256, 64)) throw Error("pin");
    if (typeof installRoot !== "string" || !isAbsolute(installRoot)
        || /^(?:\\\\|\/\/)/.test(installRoot)) throw Error("root");
    const root = realpathSync(installRoot);
    if (!samePath(resolve(installRoot), root) || /^(?:\\\\|\/\/)/.test(root))
      throw Error("resolved root");
    const manifestFile = checkedFile(root, manifestName, 64 * 1024);
    if (hash(manifestFile.bytes) !== pin.manifestSha256) throw Error("manifest identity");
    const manifest = JSON.parse(manifestFile.bytes.toString("utf8"));
    if (!keys(manifest, ["schema", "target", "sourceCommit", "payload"])
        || manifest.schema !== schema || manifest.target !== "x86_64-pc-windows-msvc"
        || manifest.sourceCommit !== pin.sourceCommit || !keys(manifest.payload, ["file", "sha256", "bytes"])
        || manifest.payload.file !== payloadName || !hex(manifest.payload.sha256, 64)
        || !Number.isSafeInteger(manifest.payload.bytes)) throw Error("manifest schema");
    const payload = checkedFile(root, payloadName, 64 * 1024 * 1024);
    if (payload.bytes.length !== manifest.payload.bytes || hash(payload.bytes) !== manifest.payload.sha256)
      throw Error("payload identity");
    return { path: payload.file, sourceCommit: pin.sourceCommit, sha256: manifest.payload.sha256 };
  } catch {
    throw Error("INDEPENDENT_ENGINE_UNAVAILABLE: verified independent solver package required");
  }
}
