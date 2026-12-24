import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

export const brandSource = readFileSync(
  new URL("../../public/asksolver.svg", import.meta.url),
);
export const brandVersion = createHash("sha256")
  .update(brandSource)
  .digest("hex")
  .slice(0, 8);
export const brandAsset = "asksolver.svg?v=" + brandVersion;
export function shareAsset(en) {
  const file = "share" + (en ? "-en" : "") + ".png";
  const bytes = readFileSync(new URL("../../site/media/" + file, import.meta.url));
  return file + "?v=" + createHash("sha256").update(bytes).digest("hex").slice(0, 8);
}

export function syncBrand(check) {
  const target = new URL("../../site/media/asksolver.svg", import.meta.url);
  if (check) {
    if (!brandSource.equals(readFileSync(target)))
      throw Error("Website mark differs from public/asksolver.svg");
    for (const name of [
      "index.html",
      "src/shared/brand.ts",
      "public/quick-start/index.html",
    ]) {
      if (
        !readFileSync(
          new URL("../../" + name, import.meta.url),
          "utf8",
        ).includes("/" + brandAsset)
      )
        throw Error("Stale brand asset version in " + name);
    }
  } else {
    writeFileSync(target, brandSource);
  }
}
