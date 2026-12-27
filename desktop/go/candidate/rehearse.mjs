// Rehearsal only. Never read a private key or persist the disposable one.
import { generateKeyPairSync } from "node:crypto";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

import product from "../../../package.json" with { type: "json" };

const [go, output, commit, sequence] = process.argv.slice(2);
const pem = join(output, "test-public.pem");
const stage = join(output, "stage");
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 3072 });
writeFileSync(pem, publicKey.export({type: "spki", format: "pem"}), {flag: "wx"});
function run(args, input) {
  execFileSync(process.execPath, ["desktop/desktop-release.mjs", ...args],
    {windowsHide: true, stdio: ["pipe", "inherit", "inherit"], input});
}
run(["pack", go, pem, sequence, "v" + product.version, commit, join(output, "payload"), stage]);
const bytes = Buffer.from(privateKey.export({type: "pkcs8", format: "pem"}));
try {
  run(["sign", pem, stage, join(output, "signed")], bytes);
} finally {
  bytes.fill(0);
}
