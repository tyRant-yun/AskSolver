import { readFile } from "node:fs/promises";
import {
  assertNoticeKeySeparation,
  productionNoticeKeys,
  productionNoticePublicationEnabled,
} from "../runtime/notices.ts";
const updatePublicKey = process.argv[2]
  ? await readFile(process.argv[2], "utf8")
  : undefined;
assertNoticeKeySeparation(productionNoticeKeys, updatePublicKey);
if (
  productionNoticePublicationEnabled ||
  Object.keys(productionNoticeKeys).length
)
  throw Error(
    "Announcements are not authorized for production packaging until deployed-predecessor proof is implemented",
  );
console.log(
  "PASS: remote notice trust remains unconfigured and isolated from update trust",
);
