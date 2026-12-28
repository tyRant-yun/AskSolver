import { metadata, download } from "./shell.mjs";
import { withdrawn, release, base, repo } from "./content.mjs";
import { brandAsset } from "./brand.mjs";
import { nativeSandboxManifest } from "./native-sandbox-assets.mjs";
export function sandbox(en){
 const t=(zh,us)=>en?us:zh,root=en?"../../":"../",bundle=nativeSandboxManifest().current;
 const assets=root+"sandbox-assets/"+bundle.id+"/";
 const title=t("已解牌局 · AskSolver","Solved hand · AskSolver"),desc=t("使用真实研究工作台浏览预计算牌局；不提供在线求解。","Explore a precomputed study in the real Research workbench; no online solving.");
 const crumb={"@context":"https://schema.org","@type":"BreadcrumbList",itemListElement:[{"@type":"ListItem",position:1,name:"AskSolver",item:base+(en?"en/":"")},{"@type":"ListItem",position:2,name:title,item:base+(en?"en/":"")+"sandbox/"}]};
 const releaseUrl=withdrawn?root+(en?"en/":"")+"windows/":repo+"/releases/tag/"+release.tag;
 return `<!doctype html>
<html lang="${t("zh-Hans","en")}" data-product-appearance="coral" data-locale-choice="${t("zh-CN","en")}" data-withdrawn="${withdrawn?"true":"false"}" data-samples="${assets}samples/" data-release="${releaseUrl}" data-download="${withdrawn?releaseUrl:download}"><head>
${metadata(en,"sandbox/",title,desc)}
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; worker-src 'none'; base-uri 'none'; form-action 'none'">
<script type="application/ld+json">${JSON.stringify(crumb)}</script>
<link rel="icon" href="${root}media/${brandAsset}"><link rel="stylesheet" href="${assets+bundle.css}">
<script type="module" src="${assets+bundle.js}"></script></head>
<body><div id="root"><noscript><h1>${title}</h1><p>${desc}</p><a href="${withdrawn?releaseUrl:download}">${t("桌面版","Desktop")}</a></noscript></div></body></html>
`;
}
