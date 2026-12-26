import { createHash } from "node:crypto";
import { closeSync, lstatSync, openSync, readSync, readdirSync, realpathSync } from "node:fs";
import { isAbsolute, join, resolve, toNamespacedPath } from "node:path";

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
  pin: "939dad1a4c903390ec05b7afc9c129947ee754135c4678c522f057399b88dfea",
  adapter: "79f0004818eda2c5bd2e50e05662f3e4cc8c6c7b2409cd76923051812d5951b3",
};
export const residentPin = {
  sourceCommit: "69b15ba59db25e06445b5d00fd26a43eb569b9d5",
  manifestSha256: "df5ae6724ec88c51a84569f1ee00276bce2af1690a6b0dbabbb624d08dd5d005",
  buildSha256: "dbdb347401f46871b6cacc0004a0a6509b513f2160495a3e1cebf59e46766b3e",
};
const trees = {
  native: "c54376059e8957ad705d823de79011dd30132d89cae07d9e7ccef20773a27865",
  compact: "e36cd221b38313968f39e114ecec33ea79d8c9e65b0ca5724aff9dd989800061",
  gpu: "f41d8ebdea6c1754915bc78c14679466a5cbcfca1c216c3616635895299f70b5",
  "study-runtime": "5556a2039e1a6d9ad3f2f90e61fe492e57b94100bebec009319df90e639378d5",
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
  // The embedded Python root uses an extended path. Win32 realpath can
  // return the same directory without its prefix. Still reject redirects.
  if (!isAbsolute(path) || !lstatSync(path).isDirectory() ||
      toNamespacedPath(realpathSync.native(path)).toLowerCase() !== toNamespacedPath(resolve(path)).toLowerCase()) {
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
