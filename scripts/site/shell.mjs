import { base, repo, release as r, withdrawn } from "./content.mjs";
import { brandAsset, shareAsset } from "./brand.mjs";
import { catalog } from "./check-samples.mjs";
export const assetPath = repo + "/releases/download/" + r.tag + "/",
  download = assetPath + r.file;
export const preview = "v" + catalog.version;
export const edition = (t) =>
  preview +
  (r.tag === preview && !withdrawn
    ? t(" 案例", " study")
    : t(" 预览", " preview"));
export const iconWin =
  '<svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true" fill="currentColor"><path d="M2 4l9-1.3v8.6H2zm10-1.5L22 1v10.3H12zM2 12.5h9v8.8L2 20zm10 0h10V23l-10-1.5z"/></svg>';
export const arrow = '<span aria-hidden="true">↗</span>';
export const play =
  '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M10 7.7v8.6l7-4.3Z" fill="currentColor"/></svg>';
export function metadata(en, slug, title, description) {
  const l = base + (en ? "en/" : "") + slug,
    img = base + "media/" + shareAsset(en);
  return `<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${description}"><meta name="robots" content="max-image-preview:large">
<link rel="canonical" href="${l}">
<link rel="alternate" hreflang="zh-Hans" href="${base + slug}">
<link rel="alternate" hreflang="en" href="${base}en/${slug}">
<link rel="alternate" hreflang="x-default" href="${base + slug}">
<meta property="og:type" content="website"><meta property="og:site_name" content="AskSolver">
<meta property="og:title" content="${title}"><meta property="og:description" content="${description}"><meta property="og:url" content="${l}">
<meta property="og:locale" content="${en ? "en_US" : "zh_CN"}"><meta property="og:locale:alternate" content="${en ? "zh_CN" : "en_US"}">
<meta property="og:image" content="${img}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta property="og:image:alt" content="AskSolver"><meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${img}"><meta name="twitter:title" content="${title}"><meta name="twitter:description" content="${description}">`;
}
export const brand = (media, href) =>
  `<a class="as-brand" href="${href}" aria-label="AskSolver"><img src="${media + brandAsset}" alt="" width="40" height="40">AskSolver</a>`;
export const locale = (en, href) =>
  `<a id="language" class="as-lang" href="${href}" lang="${en ? "zh-Hans" : "en"}" hreflang="${en ? "zh-Hans" : "en"}"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="12" cy="12" r="10"/><ellipse cx="12" cy="12" rx="4.3" ry="10"/><path d="M2 12h20"/></svg>${en ? "中文" : "English"}</a>`;
