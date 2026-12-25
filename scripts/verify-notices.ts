import { readFile } from "node:fs/promises";
import {
  productionNoticeKeys,
  productionNoticePublicationEnabled,
  verifyNoticeWire,
} from "../runtime/notices.ts";
if (!productionNoticePublicationEnabled)
  throw Error(
    "Announcement production publishing is disabled pending deployed-predecessor proof.",
  );
const input = process.argv[2];
if (!input) throw Error("Pass a signed notice envelope file");
const { feed, digest } = verifyNoticeWire(
  await readFile(input, "utf8"),
  productionNoticeKeys,
);
if (Date.parse(feed.issuedAt) > Date.now() + 10 * 60_000)
  throw Error("Notice feed is not yet valid");
if (Date.parse(feed.validUntil) <= Date.now()) {
  if (!process.argv.includes("--allow-expired-history"))
    throw Error("Notice feed expired");
  console.warn(
    "Old signed feed is expired; clients will not display it as an active notice.",
  );
}
console.log(
  JSON.stringify({
    generation: feed.generation,
    digest,
    validUntil: feed.validUntil,
  }),
);
