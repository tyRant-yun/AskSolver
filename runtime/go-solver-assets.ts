import { createHash } from "node:crypto";
import { closeSync, lstatSync, openSync, readSync, readdirSync, realpathSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";

// Only the frozen compatibility files and their build receipt come from d43a599.
// Compact, Resident and Study are separately rebuilt from the pinned Core commit.
// Each directory binds the sorted UTF-8 relative name, NUL and binary SHA-256
// of every file, including licenses, native libraries and Python search paths.
export const solverOrigin = "d43a599fafce21b2bee6821f98fe009754a65ee0";
// The starter study uses the frozen postflop reader, not Compact or Resident.
export const postflopPin = {
  sourceCommit: "2b5ab132af8bd1a4ec2d4a75ed477c1033f862eb",
  manifestSha256: "16234fbb27a39854b0a864b4ae8c067557b115d7e3fc92857e72457319855ef2",
};
export const compactPin = {
  pin: "69f5469c4cebe5bb1b2239c70de3cc8c6fa47dd3c87eb2843a35d7fb65713889",
  adapter: "79f0004818eda2c5bd2e50e05662f3e4cc8c6c7b2409cd76923051812d5951b3",
};
export const residentPin = {
  sourceCommit: "f5053cdce4e40c2ac71280c6960caed6fa183f88",
  manifestSha256: "35aaa86d0988b7d4e4f13abfbceaa4e5c83fdb1266fef4224e509fa931b9e6e6",
  buildSha256: "6161a94bf3e2f286354ee7b39f474fb3b12ccc31ac18ae493d3edbc396d9f974",
};
const trees = {
  native: "c54376059e8957ad705d823de79011dd30132d89cae07d9e7ccef20773a27865",
  compact: "4a773923990e3f301373a1aacd89d7c6b30dba22c2a9bab38e0b021b638e643a",
  gpu: "bdcc8049f4fbbff17dce3d59d8fb9daae81d4a72b99fdb8d56dc7b215a79e673",
  "study-runtime": "8fd1fe31bdf320b92609fd68159c578c6d0c0436557a7a4151d2728c49f66f3c",
  starter: "c586a98505f322f85e81f0c3fb9243caeae54331456972bee399d1c3b63ff238",
  engines: "663c172aa5502a18f4ea1fc199dc13084d379bd76705a44ec91290aa1afd3d35",
  config: "96e9dc543875fe030ff71ee5b47f1c2cd985e799f6cdc420a1322a45018f5409",
};
const singles = {
  "components.lock.json": "a29af0a8bcc8706e3c0aa026c040e7b6d7447685aeee29f2eae7289fe188bb73",
  "compact-entry.py": compactPin.adapter,
  "node.exe": "48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e",
  "NODE-LICENSE.txt": "64baf6633cdbe45fcb8c0cabcb9c278b325b1ff1f828b51481d4e4e2b4c8c7c6",
};

export function plainDirectory(path: string) {
  if (!isAbsolute(path) || !lstatSync(path).isDirectory() ||
      realpathSync.native(path).toLowerCase() !== resolve(path).toLowerCase()) {
    throw Error("Solver assets require an absolute, non-redirected directory");
  }
}

function inventory(root: string, prefix = "", paths: string[] = []) {
  if (prefix.length > 200) throw Error("Solver inventory path too long");
  for (const item of readdirSync(join(root, prefix), { withFileTypes: true })) {
    if (item.isSymbolicLink() || !/^[A-Za-z0-9_+.-]+$/.test(item.name) || /[.]$/.test(item.name))
      throw Error("Unsafe solver asset path");
    const path = prefix + item.name;
    if (item.isDirectory()) inventory(root, path + "/", paths);
    else if (item.isFile() && paths.length < 512) paths.push(path);
    else throw Error("Unexpected solver asset");
  }
  return paths;
}

// Never infer trust from an on-disk pin file. Verify before copying, after
// copying and before initializing a runtime. No executable from the source runs.
export function solverFiles(root: string) {
  plainDirectory(root);
  const files: string[] = [];
  const buffer = Buffer.allocUnsafe(256 * 1024);
  const hash = (name: string) => {
    const file = join(root, name);
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.size > 100 * 1024 ** 2)
      throw Error("Invalid solver binary or data file");
    const fd = openSync(file, "r");
    try {
      const h = createHash("sha256");
      for (;;) {
        const n = readSync(fd, buffer);
        if (n === 0) break;
        h.update(buffer.subarray(0, n));
      }
      files.push(name);
      return h.digest();
    } finally { closeSync(fd); }
  };
  for (const [dir, pin] of Object.entries(trees)) {
    const base = join(root, dir);
    plainDirectory(base);
    const h = createHash("sha256");
    for (const name of inventory(base).sort()) {
      h.update(name + "\0").update(hash(dir + "/" + name));
    }
    if (h.digest("hex") !== pin) throw Error("Solver inventory mismatch: " + dir);
  }
  for (const [name, pin] of Object.entries(singles)) {
    if (hash(name).toString("hex") !== pin) throw Error("Solver asset mismatch: " + name);
  }
  return files;
}
