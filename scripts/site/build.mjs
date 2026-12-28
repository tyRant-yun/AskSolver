import { syncBrand } from "./brand.mjs";
import { syncBrowserAssets } from "./browser-assets.mjs";
import { slugs, guide } from "./guides.mjs";
import { renderHome } from "./home.mjs";
import { dirname } from "node:path";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { base } from "./content.mjs";
import { checkCurrentSourceData } from "./native-sandbox-assets.mjs";
checkCurrentSourceData();
syncBrand(process.argv.includes("--check"));
syncBrowserAssets(process.argv.includes("--check"));
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${["", ...slugs]
  .flatMap((slug) =>
    ["", "en/"].map(
      (language) => `  <url><loc>${base}${language}${slug}</loc>
    <xhtml:link rel="alternate" hreflang="zh-Hans" href="${base}${slug}"/>
    <xhtml:link rel="alternate" hreflang="en" href="${base}en/${slug}"/>
    <xhtml:link rel="alternate" hreflang="x-default" href="${base}${slug}"/>
  </url>`,
    ),
  )
  .join("\n")}
</urlset>
`;
for (const [path, content] of Object.entries({
  // Old bookmarks remain usable without retaining the retired data or indexing it.
  ...Object.fromEntries(["study-bb77","study-first-query","study-river-lock"].flatMap(page=>["","en/"].map(lang=>{
    const to="../sandbox/?case=astra&amp;from=archive";
    return [lang+page+"/index.html",`<!doctype html><html lang="${lang?"en":"zh-Hans"}"><meta charset="utf-8"><meta name="robots" content="noindex"><meta http-equiv="refresh" content="0;url=${to}"><title>AskSolver</title><a href="${to}">${lang?"Open the current study":"打开当前牌局"}</a></html>\n`];
  }))),
  "index.html": renderHome(false),
  "en/index.html": renderHome(true),
  ...Object.fromEntries(
    slugs.flatMap((slug) => [
      [slug + "index.html", guide(slug, false)],
      ["en/" + slug + "index.html", guide(slug, true)],
    ]),
  ),
  "llms.txt": readFileSync("llms.txt","utf8").replaceAll("\r\n","\n"),
  "sitemap.xml": sitemap,
  "robots.txt": `User-agent: *\nAllow: /\nSitemap: ${base}sitemap.xml\n`,
})) {
  const file = "site/" + path;
  if (process.argv.includes("--check")) {
    if (readFileSync(file, "utf8").replaceAll("\r\n", "\n") !== content)
      throw Error("Regenerate " + file);
  } else {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
}
