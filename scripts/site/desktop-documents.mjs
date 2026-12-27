// Only replace the withdrawal sections. Other product and research material stays in place.
import assert from "node:assert/strict";
import { base, desktopCopy, installPrompt, repo } from "./content.mjs";
import { withdrawal } from "./withdrawal.mjs";

function replaceOnce(text, pattern, next) {
  const matches = [...text.matchAll(pattern)];
  assert.equal(matches.length, 1, "Review changed withdrawal text: " + pattern);
  return text.replace(pattern, () => next);
}

export function desktopDocuments(r, read) {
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
