// Private key is consumed through bounded stdin only after production predecessor proof.
import { readFile, writeFile } from "node:fs/promises";
import { noticeFeed } from "../contracts/notices.ts";
import {
  verifyNoticeWire,
  validateNoticeTransition,
} from "../runtime/notices.ts";
import {
  observeDeployed,
  productionPolicy,
  prepareProductionSource,
  reviewPublication,
  signEnvelope,
} from "./notice-operator.ts";
const [mode, input, output, keyId, previous, extra] = process.argv.slice(2);
if (
  !["--fixture", "--production"].includes(mode) ||
  !input ||
  !output ||
  !keyId ||
  extra ||
  (mode === "--production" && previous)
)
  throw Error(
    "Use --fixture input.json output.json key-id [previous.json] OR --production input.json output.json key-id; private PEM stdin",
  );
if (mode === "--fixture" && productionPolicy.stage !== "disabled")
  throw Error("Use a separate disabled fixture checkout");
if (mode === "--production" && productionPolicy.stage === "disabled")
  throw Error("Production signing has not been provisioned");
const source = noticeFeed.parse(JSON.parse(await readFile(input, "utf8")));
const deployed =
  mode === "--production" ? await observeDeployed(productionPolicy) : undefined;
const prepared = deployed
  ? prepareProductionSource(productionPolicy, deployed, source)
  : source;
let size = 0;
const chunks: Buffer[] = [];
for await (const c of process.stdin) {
  const bytes = Buffer.from(c);
  size += bytes.length;
  if (size > 32768) throw Error("Private PEM input too large");
  chunks.push(bytes);
}
const key = Buffer.concat(chunks).toString("utf8");
const signed = signEnvelope(
  prepared,
  keyId,
  key,
  deployed ? productionPolicy.keys : undefined,
);
let review: unknown;
if (deployed)
  review = reviewPublication(
    productionPolicy,
    deployed,
    signed.wire,
    "prepare",
  );
else {
  if (
    Date.parse(source.validUntil) <= Date.now() ||
    Date.parse(source.issuedAt) > Date.now() + 600000
  )
    throw Error("Notice feed is expired or not yet valid");
  if (previous)
    validateNoticeTransition(
      verifyNoticeWire(await readFile(previous, "utf8"), signed.publicKeys)
        .feed,
      source,
      true,
    );
  else if (source.generation !== 1)
    throw Error("Verified preceding feed required after generation 1");
}
await writeFile(output, signed.wire, { flag: "wx" });
console.log(
  JSON.stringify({
    generation: source.generation,
    bytes: Buffer.byteLength(signed.wire),
    keyId,
    review,
  }),
);
