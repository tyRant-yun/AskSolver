import { release, repo, withdrawn } from "./content.mjs";
import { identity } from "../../desktop/go/launcher/identity.mjs";

export { withdrawn };
const paused = withdrawn === true && release.tag === "v0.3.9" && release.source === "d43a599";
const desktop = withdrawn === false && /^v\d+\.\d+\.\d+$/.test(release.tag) && !release.offline &&
  release.manualInstall === true && release.signed === false &&
  /^[a-f0-9]{40}$/.test(release.source) && /^[a-f0-9]{64}$/.test(release.skillSha256);
if (desktop) identity(release.serial ?? (release.tag === "v0.4.0" ? "1" : ""), release.tag, release.source);
if (!paused && !desktop)
  throw Error("Review the Windows distribution state and release identity together");

export function withdrawal(t) {
  const status = t("v0.3.9 已撤回", "v0.3.9 withdrawn");
  const problem = t(
    "v0.3.9 使用统一策略存档时，GPU 求解可能在测量显存前就失败。仅凭这个错误无法判断显存是否不足，也不能认定所有存档都已损坏。",
    "In v0.3.9, GPU solves using the unified strategy archive can fail before video memory is measured. This error alone does not establish a VRAM shortage or damage to all saved studies.",
  );
  const safety = t(
    "请保留原安装目录、研究文件和工作区。不要删除、迁移或用旧版本覆盖 PolicyV1。",
    "Keep your installation, studies and workspace in place. Do not delete, migrate or overwrite PolicyV1 with an older version.",
  );
  const stop = t(
    "请停止下载和安装 v0.3.9，也不要让 Agent 代装。请等待经过验证的正式版本。",
    "Do not download or install v0.3.9, including through an agent. Wait for a verified release.",
  );
  return { status, problem, safety, stop };
}

export function windowsStatus(t) {
  const { status, problem, safety, stop } = withdrawal(t);
  return {
    heading: t("Windows 版暂停分发", "Windows downloads paused"),
    title: t("AskSolver v0.3.9 已撤回｜保留 Windows 工作区", "AskSolver v0.3.9 withdrawn | Keep your Windows workspace"),
    desc: stop,
    aside: `<h2>${status}</h2><p>${stop}</p>
<p><a href="../known-issues/">${t("已知问题与恢复指引", "Known issues and recovery")}</a></p>
<p><a href="${repo}/issues/new?template=bug.yml">${t("报告问题", "Report an issue")}</a></p>`,
    steps: [
      [t("哪些情况可能受影响", "What can go wrong"), problem],
      [
        t("如果已经安装", "If you already installed it"),
        safety,
        "<code>%LOCALAPPDATA%\\AskSolver\\PolicyV1</code>",
        t("GitHub 上显示的上一正式版不适合作为覆盖安装方案。请保留系统防护和签名校验。",
          "Do not install the previous release shown on GitHub over this workspace. Keep system protections and signature checks enabled."),
      ],
      [
        t("如果遇到错误", "If you see an error"),
        t("请记录实际版本、触发步骤和报错内容。反馈前请移除日志或截图中的密钥及私人研究数据。",
          "Record the running version, steps and error message. Remove keys and private study data from screenshots or logs before sharing them."),
      ],
    ],
  };
}
