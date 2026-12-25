import { readFile } from "node:fs/promises";
import {
  observeDeployed,
  productionPolicy,
  reviewPublication,
} from "./notice-operator.ts";
const [mode, input = "site/notices/v1/feed.json", extra] =
  process.argv.slice(2);
if (extra || !["--prepare-deploy", "--readback"].includes(mode))
  throw Error(
    "Use --prepare-deploy [site/notices/v1/feed.json] or --readback [site/notices/v1/feed.json]",
  );
let wire: string | null;
try {
  wire = await readFile(input, "utf8");
} catch (e) {
  if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  wire = null;
}
const deployed = await observeDeployed(productionPolicy);
const result = reviewPublication(
  productionPolicy,
  deployed,
  wire,
  mode === "--readback" ? "readback" : "prepare",
);
console.log(JSON.stringify(result));
