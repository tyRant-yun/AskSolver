import { verifyNoticeWire } from "../runtime/notices.ts";
import { assertPublicationAnchor } from "../runtime/notice-publication.ts";
import { readFile } from "node:fs/promises";
import {
  observeDeployed,
  productionPolicy,
  reviewPublication,
} from "./notice-operator.ts";
const [mode, input = "site/notices/v1/feed.json", extra] =
  process.argv.slice(2);
if (extra || !["--local", "--prepare-deploy", "--prepare-publication", "--readback"].includes(mode))
  throw Error(
    "Use --local|--prepare-deploy|--prepare-publication|--readback [site/notices/v1/feed.json]",
  );
let wire: string | null;
try {
  wire = await readFile(input, "utf8");
} catch (e) {
  if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  wire = null;
}
if (mode === "--local") {
  if (productionPolicy.stage === "disabled") {
    if (wire !== null) throw Error("Disabled local source must not contain a notice feed");
    console.log(JSON.stringify({ action: "local-disabled", deployVerified: false }));
  } else {
    if (wire === null) throw Error("Expected local signed notice feed");
    const verified = verifyNoticeWire(wire, productionPolicy.keys);
    if (productionPolicy.stage === "active") assertPublicationAnchor(verified, productionPolicy.genesisDigest);
    else if (verified.feed.generation !== 1 || !verified.feed.publication) throw Error("Expected reviewed empty GENESIS");
    console.log(JSON.stringify({ action: "local-signature", generation: verified.feed.generation, digest: verified.digest, deployVerified: false }));
  }
} else {
  const fetcher = mode === "--readback"
    ? (await import("./site/readback-fetch.mjs")).readbackFetch
    : fetch;
  const deployed = await observeDeployed(productionPolicy, fetcher);
  const result = reviewPublication(
    productionPolicy,
    deployed,
    wire,
    mode === "--readback" ? "readback" : mode === "--prepare-publication" ? "prepare" : "ordinary",
  );
  console.log(JSON.stringify(result));
}
