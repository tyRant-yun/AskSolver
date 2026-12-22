import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = "docs/task-packs";
const sections = [
  ["计算引擎与原生适配", /^(cpu-|resident-|solver-(?!study))/],
  ["研究工作台与存档", /^(study-|solver-study-|unified-study|range-|preflop-)/],
  [
    "练习、复盘与对手",
    /^(bot-|hu-(?:bot|sng|reference-bot|reference-entry)-|sixmax-|practic|review-|unified-policy)/,
  ],
  ["参考数据与数值", /^(hu-|pio-|reference-)/],
  ["界面、发布及工程", /.*/],
].map(([name, pattern]) => ({ name, pattern, files: [] }));
for (const name of readdirSync(root).sort()) {
  if (name === "README.md" || !/\.(md|json)$/.test(name)) continue;
  const text = readFileSync(join(root, name), "utf8");
  const title = text.match(/^#[ \t]+(.+)$/m)?.[1]?.trim() ?? name;
  const label = title.replace(/[\[\]]/g, "");
  const date = name.match(/\d{4}-\d{2}-\d{2}/)?.[0];
  const section = sections.find(({ pattern }) => pattern.test(name));
  section.files.push({ name, date, label });
}

const lines = [
  "# 任务记录与验收索引",
  "",
  "按主题查找历史输入、决策和验收条件。日期取自文件名。先核对[当前版本](../current-status.md)和[源码地图](../source-map.md)，再使用旧记录。",
  "",
  "更新命令为 `node scripts/task-index.mjs`。原始文件名和已有链接保持不变。",
];
for (const { name, files } of sections) {
  lines.push("", "## " + name + "（" + files.length + "）", "");
  files.sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
  for (const file of files) {
    lines.push(
      "- " +
        (file.date ? file.date + " · " : "") +
        "[" +
        file.label +
        "](" +
        file.name +
        ")",
    );
  }
}
const file = join(root, "README.md");
const content = lines.join("\n") + "\n";
if (process.argv.includes("--check")) {
  if (readFileSync(file, "utf8").replaceAll("\r\n", "\n") !== content)
    throw Error("Refresh task index with node scripts/task-index.mjs");
} else writeFileSync(file, content);
