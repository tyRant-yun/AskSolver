// Offline authoring helper: no network, no production credentials in repository.
import { createPrivateKey, createPublicKey, sign } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { text } from "node:stream/consumers";
import { noticeFeed } from "../contracts/notices.ts";
import {
  validateNoticeTransition,
  verifyNoticeWire,
  productionNoticeKeys,
  productionNoticePublicationEnabled,
} from "../runtime/notices.ts";

const [input, output, keyId, previous, extra] = process.argv
  .slice(2)
  .filter((x) => x !== "--fixture");
const fixture = process.argv.includes("--fixture");
// No real signing until publication can attest the actual deployed predecessor.
// A local simulation may still exercise the protocol but cannot pass site gate.
if (
  !fixture ||
  productionNoticePublicationEnabled ||
  Object.keys(productionNoticeKeys).length ||
  extra
)
  throw Error(
    "Announcement production signing is disabled; use --fixture only with disposable test keys.",
  );
if (!input || !output || !keyId)
  throw Error(
    "usage: sign-notices.ts --fixture input.json new-output.json key-id [previous-feed.json] < disposable-private-key.pem",
  );
const source = noticeFeed.parse(JSON.parse(await readFile(input, "utf8")));
const key = createPrivateKey(await text(process.stdin));
const bytes = Buffer.from(JSON.stringify(source));
const signature = sign(
  "RSA-SHA256",
  Buffer.concat([Buffer.from("asksolver.notice/1\n" + keyId + "\n"), bytes]),
  key,
);
const wire = JSON.stringify({
  keyId,
  payload: bytes.toString("base64"),
  signature: signature.toString("base64"),
});
const publicKey = createPublicKey(key);
if (Object.keys(productionNoticeKeys).length) {
  if (
    !Object.hasOwn(productionNoticeKeys, keyId) ||
    !createPublicKey(productionNoticeKeys[keyId]).equals(publicKey)
  )
    throw Error("Notice signing key is not the pinned public key");
}
const keys = {
  ...productionNoticeKeys,
  [keyId]: publicKey.export({ type: "spki", format: "pem" }).toString(),
};
if (
  Date.parse(source.validUntil) <= Date.now() ||
  Date.parse(source.issuedAt) > Date.now() + 600000
)
  throw Error("Notice feed is expired or not yet valid");
verifyNoticeWire(wire, keys);
if (previous)
  validateNoticeTransition(
    verifyNoticeWire(await readFile(previous, "utf8"), keys).feed,
    source,
    true,
  );
else if (source.generation !== 1)
  throw Error("A verified preceding feed is required after generation 1.");
await writeFile(output, wire, { flag: "wx" });
console.log(
  JSON.stringify({
    generation: source.generation,
    bytes: Buffer.byteLength(wire),
    keyId,
  }),
);
