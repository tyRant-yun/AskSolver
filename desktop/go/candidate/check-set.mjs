// Exercise the very same readback contract as the public workflow, without network access.
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { verifyMetadata } from "../../../scripts/check-published-site.mjs";
import { deltaManifest,loadDelta } from "../../../scripts/site/delta-proof.mjs";
import { repo,release } from "../../../scripts/site/content.mjs";

import product from "../../../package.json" with { type: "json" };
import { productVersion } from "../launcher/identity.mjs";

const dir = process.argv[2];
const version = productVersion(product.version);
const tag = "v" + version, file = "AskSolver-" + version + "-win-x64.exe", skill = "asksolver-research-" + version + ".zip";
const assets = [];
for (const name of await readdir(dir)) {
  const path = join(dir, name);
  const hash = createHash("sha256");
  for await (const block of createReadStream(path)) hash.update(block);
  assets.push({name, state: "uploaded", size: (await stat(path)).size, digest: "sha256:" + hash.digest("hex"),
    browser_download_url: repo + "/releases/download/" + tag + "/" + name});
}
const exe = assets.find(a => a.name === file);
const expected = {tag, file, skill, bytes: exe.size, sha256: exe.digest.slice(7)};
if(process.argv[3])expected.delta=loadDelta(process.argv[3],dir,tag===release.tag?release.delta?.baseTag:release.tag,repo);
verifyMetadata({assets, tag_name: tag, draft: false, prerelease: false, html_url: repo + "/releases/tag/" + tag},
  expected, await readFile(join(dir, "SHA256.txt")),expected.delta?await readFile(join(dir,deltaManifest)):undefined);
console.log(JSON.stringify({offline: true, assets: assets.map(({name, size, digest}) => ({name, size, digest}))}, null, 2));
