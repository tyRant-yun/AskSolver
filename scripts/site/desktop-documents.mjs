// Only replace the withdrawal sections. Other product and research material stays in place.
import assert from "node:assert/strict";
import { base, desktopCopy, desktopWorkspace, installPrompt, repo, release as previous, withdrawn } from "./content.mjs";
import { withdrawal } from "./withdrawal.mjs";

function replaceOnce(text, pattern, next) {
  const matches = [...text.matchAll(pattern)];
  assert.equal(matches.length, 1, "Review changed withdrawal text: " + pattern);
  return text.replace(pattern, () => next);
}

export function desktopDocuments(r, read) {
  if (!withdrawn) return advanceDocuments(previous,r,read);
  const files = new Map();
  const url = repo + "/releases/download/" + r.tag + "/";
  const guide = repo + "/blob/" + r.tag + "/INSTALL-AGENT.md";
  const notes = repo + "/releases/tag/" + r.tag;
  const install = [];

  for (const en of [false, true]) {
    const t = (zh, us) => en ? us : zh;
    const home = base + (en ? "en/" : "");
    const notice = withdrawal(t);
    const copy = desktopCopy(t);
    const status = `**[${r.label} · ${r.platform}](${notes})** · ${r.date} UTC`;
    const links = `[${t("独立安装包", "Standalone installer")}](${url + r.file}) · [${t("研究 Skill", "Research skill")}](${url + r.skill}) · [SHA256.txt](${url}SHA256.txt)`;
    const setup = [
      status,
      copy.runtime,
      links,
      t("使用前，在下载目录用 PowerShell 计算所选文件的 SHA-256，与本版清单的同名条目比对。Skill 仅供需要 Agent 接入的用户选装。",
        "In the download folder, use PowerShell to compare each SHA-256 with the matching entry in this release’s list. The skill is optional for agent access."),
      ["```powershell", "Get-FileHash -Algorithm SHA256 .\\" + r.file, "Get-FileHash -Algorithm SHA256 .\\" + r.skill, "```"].join("\n"),
      copy.publisher,
      copy.workspace,
      copy.reopen,
      "`" + copy.executable + "`",
      `[${t("安装与校验", "Installation guide")}](${home}windows/) · [${t("让 Agent 安装", "Agent setup")}](${guide})`,
      "> " + installPrompt(t, guide),
      `**[${notice.status}](${home}known-issues/)**  ${notice.problem} ${notice.safety}`,
    ].join("\n\n");
    install.push((en ? "## English setup" : "# AskSolver Windows 安装与校验") + "\n\n" + setup);

    const path = en ? "README.en.md" : "README.md";
    let doc = replaceOnce(read(path), /^> \*\*v0\.3\.9 (?:withdrawn|已撤回).*$/gm, "> " + status + " · " + links);
    doc = replaceOnce(doc, /\[(?:如何保留工作区|How to protect your workspace)\]/g, t("[安装与工作区]", "[Installation and workspace]"));
    doc = replaceOnce(doc, /(?<=^## Windows (?:工作区|workspace)\n\n)(?:In )?v0\.3\.9[\s\S]*?(?=^## (?:接入 AI|Connect AI)\n)/gm, setup + "\n\n");
    doc = replaceOnce(doc, /^\| (?:分发状态|Distribution) \| v0\.3\.9 .*$/gm,
      t(`| 分发状态 | [${r.tag}](${notes}) 使用独立 DesktopV1 工作区。请另外核对实际运行版本。 |`,
        `| Distribution | [${r.tag}](${notes}) uses a separate DesktopV1 workspace. Check the running version separately. |`));
    files.set(path, doc);
  }
  files.set("site/windows-installation.md", install.join("\n\n") + "\n");
  files.set("site/quick-start.md", replaceOnce(read("site/quick-start.md"),
    /\[撤回说明\]\(windows-installation\.md\)/g, "[安装与校验](windows-installation.md)"));

  let index = replaceOnce(read("llms.txt"), /^- \*\*v0\.3\.9 withdrawn .*$/gm, [
    `- [${r.tag} Windows setup and optional research skill](${guide}). Standalone EXE with CEF. No external WebView2. Verify both downloads against SHA256.txt for this tag. Wait for the user to grant read-only access.`,
    "- DesktopV1 is separate. Keep older workspaces in place. No automatic upgrade or migration from PolicyV1. v0.3.9 remains withdrawn. Do not install it or overwrite studies with an older version.",
  ].join("\n"));
  index = replaceOnce(index, /Windows 撤回说明/g, "Windows 安装指南");
  files.set("llms.txt", replaceOnce(index, /Windows withdrawal notice/g, "Windows installation guide"));

  const releaseRecord = [
    `**[${r.label} · ${r.platform}](${notes})**，公开日期 ${r.date} UTC，源码提交 [${r.source}](${repo}/commit/${r.source})。`,
    `| 公开附件 | 用途 |\n|---|---|\n` +
    `| [${r.file}](${url + r.file}) | 独立安装包，${r.bytes} 字节，SHA-256 \`${r.sha256}\` |\n` +
    `| [${r.skill}](${url + r.skill}) | 选装研究 Skill，SHA-256 \`${r.skillSha256}\` |\n` +
    `| AskSolver-desktop-win-x64.zip | 完整更新包 |\n` +
    `| AskSolver-desktop-win-x64.ticket | 更新包票据 |\n` +
    `| AskSolver-desktop-win-x64.installers.ticket | 安装包票据 |\n` +
    `| [SHA256.txt](${url}SHA256.txt) | 上述五个附件的摘要 |\n`,
    desktopCopy((zh) => zh).publisher,
    desktopCopy((zh) => zh).workspace,
    `[安装说明](${base}windows/) · [English](${base}en/windows/) · [Agent](${guide})`,
    "### v0.3.9 已撤回",
    withdrawal((zh) => zh).problem + withdrawal((zh) => zh).safety,
  ].join("\n\n");
  let doc = replaceOnce(read("docs/site-release.md"), /\*\*v0\.3\.9 已撤回，Windows 版暂停分发。\*\*[\s\S]*?(?=撤回仅将 GitHub Release 498331638)/g, releaseRecord + "\n\n");
  doc = replaceOnce(doc, /Windows downloads are paused\. \[Keep your existing workspace\]/g, "[Install DesktopV1 and keep your existing workspace]");
  files.set("docs/site-release.md", doc);
  return files;
}

// Update only distribution claims. Media provenance, example versions, and the user-written
// narrative are independent of the current download (including a historical v0.4.0 film).
export function advanceDocuments(old,r,read) {
  const paths=["README.md","README.en.md","site/windows-installation.md","site/quick-start.md","llms.txt","docs/site-release.md"];
  const output=new Map();
  const terms = x=>[x.tag,x.file,x.skill,x.bytes,x.sha256,x.skillSha256,x.source,x.date].map(String);
  const oldDir=repo+"/releases/download/"+old.tag+"/", nextDir=repo+"/releases/download/"+r.tag+"/";
  function advance(line) {
    const taggedInstall=repo+"/blob/"+old.tag+"/INSTALL-AGENT.md";
    const taggedRelease=repo+"/releases/tag/"+old.tag;
    const currentClaim=line.includes(oldDir)||line.includes(taggedInstall)||line.includes(taggedRelease)||line.includes(old.file)||line.includes(old.skill);
    if (!currentClaim) return line;
    const to=terms(r);
    for (const [i,from] of terms(old).entries()) line=line.replaceAll(from,to[i]);
    return line;
  }
  for (const path of paths) {
    const src=read(path);
    let next=src.split("\n").map(advance).join("\n");
    for (const en of [false, true]) {
      const t=(zh, us)=>en?us:zh;
      next=next.replaceAll(desktopWorkspace(t,old),desktopWorkspace(t,r));
    }
    if(path==="docs/site-release.md") {
      next=next.replace(/^可选增量包：.*\n?/gm,"");
      if(r.delta) {
        const name="AskSolver-desktop-win-x64.from-"+r.delta.base+".delta";
        next=replaceOnce(next,/^### v0\.3\.9 已撤回$/gm,`可选增量包：${r.delta.baseTag} 的匹配 ZIP → ${r.tag}，[差分包](${nextDir+name})、[对应票据](${nextDir+name}.ticket)、[独立校验清单](${nextDir}SHA256.delta.txt)。差分附件已验证，不代表每个旧客户端都可自动消费；请按本版发行说明及实际更新器能力选择传输。\n\n### v0.3.9 已撤回`);
      }
    }
    if(path.startsWith("README") || path==="site/windows-installation.md") {
      for (const target of [nextDir+r.file,nextDir+r.skill,nextDir+"SHA256.txt",repo+"/blob/"+r.tag+"/INSTALL-AGENT.md"])
        assert(next.includes(target),path+" missing current distribution link "+target);
    }
    if(path==="docs/site-release.md") for (const term of [r.source,r.sha256,r.skillSha256]) assert(next.includes(term),"Missing current site-release evidence: "+term);
    output.set(path,next);
  }
  return output;
}
