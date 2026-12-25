import { readFile } from "node:fs/promises";
import { spkiDigest } from "../runtime/notice-publication.ts";
import { assertNoticeKeySeparation, compareVersions } from "../runtime/notices.ts";
import {
  observeDeployed,
  productionPolicy,
  reviewPublication,
} from "./notice-operator.ts";
const updatePublicKey = process.argv[2]
  ? await readFile(process.argv[2], "utf8")
  : undefined;
assertNoticeKeySeparation(productionPolicy.keys, updatePublicKey);
const version: string = JSON.parse(await readFile("package.json", "utf8")).version;
if (updatePublicKey && compareVersions(version, "0.3.8") >= 0 && productionPolicy.stage !== "active")
  throw Error("Signed v0.3.8+ requires reviewed active Notice Center; package cannot silently disable it");
if (productionPolicy.stage === "disabled") {
  console.log(
    "PASS: remote notice trust remains unconfigured and isolated from update trust",
  );
} else {
  if (productionPolicy.stage !== "active" || !updatePublicKey)
    throw Error(
      "Package only an active reviewed notice epoch with distinct update pin",
    );
  if (spkiDigest(updatePublicKey) !== productionPolicy.updateSpkiSha256)
    throw Error("Actual updater pin differs from reviewed update SPKI");
  const deployed = await observeDeployed(productionPolicy);
  const wire = await readFile("site/notices/v1/feed.json", "utf8");
  const proof = reviewPublication(productionPolicy, deployed, wire, "readback");
  // An expired deployed notice is safe but a new release must start with a
  // fresh, independently verified operational channel.
  if ("expired" in proof && proof.expired)
    throw Error("Renew notice feed before packaging");
  console.log(JSON.stringify(proof));
}
