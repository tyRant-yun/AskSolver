#pragma once

#include <string_view>

namespace workbench {

// Only literals from ProductShell, Community, NoticeCenter and the pinned AskSolver
// research cards. Never pass a URL obtained from the renderer to the shell.
constexpr const wchar_t* PublicLink(std::wstring_view url, bool main_frame,
                                    bool local_source, bool gesture) {
  if (!gesture || !main_frame || !local_source) return nullptr;
  constexpr const wchar_t* destinations[] = {
      L"https://tyrant-yun.github.io/AskSolver/",
      L"https://tyrant-yun.github.io/AskSolver/en/",
      L"https://discord.gg/zXvZ8qUN7u",
      L"https://github.com/tyRant-yun/AskSolver",
      L"https://tyrant-yun.github.io/AskSolver/known-issues/",
      L"https://tyrant-yun.github.io/AskSolver/en/known-issues/",
      L"https://github.com/tyRant-yun/AskSolver/blob/bfc4ed9/runtime/research/theory.ts",
      L"https://github.com/tyRant-yun/AskSolver/blob/bfc4ed9/docs/examples/river-lock.md",
      L"https://github.com/tyRant-yun/AskSolver/blob/8580e95d0a3dcb52df5648c673c539606e4f203a/docs/research-agent.md",
      L"https://github.com/tyRant-yun/AskSolver/blob/2dfb1fab76e13f41f29ea8266655a37fc261b3ed/docs/examples/bb-77.md",
      L"https://github.com/tyRant-yun/AskSolver/blob/2dfb1fab76e13f41f29ea8266655a37fc261b3ed/docs/examples/river-lock.md",
      L"https://github.com/tyRant-yun/AskSolver/blob/0e5e8e64712c4b260546690dfd2cd3cbd822b209/site/media/workbench-evidence.json",
  };
  for (auto* target : destinations) {
    if (url == target) return target;
  }
  return nullptr;
}

constexpr bool BackupName(std::string_view name) {
  if (name == "asksolver-analysis-backup.json" ||
      name == "asksolver-hands-backup.json" ||
      name == "asksolver-s1-backup.json" ||
      name == "asksolver-diagnostics.json" ||
      name == "asksolver-latency.json" ||
      name == "asksolver-workspace.json" ||
      name == "asksolver-original-storage.json" ||
      name == "asksolver-before-reset.json") return true;
  // RangeStudio emits AskSolver-HU-100bb.json or a 6max seat pair.
  if (!(name.starts_with("AskSolver-HU-") || name.starts_with("AskSolver-6max-")) ||
      name.size() > 70 || !name.ends_with("bb.json")) return false;
  const auto stem = name.substr(0, name.size() - 7);
  return stem.find_first_not_of("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-.") ==
             std::string_view::npos &&
         stem.find("..") == std::string_view::npos;
}

constexpr bool ExportType(std::string_view name, std::string_view mime) {
  return (mime == "application/json" && BackupName(name)) ||
         ((mime == "text/markdown" || mime == "text/markdown;charset=utf-8") &&
          name == "asksolver-research.md");
}

static_assert(PublicLink(L"https://tyrant-yun.github.io/AskSolver/en/", true, true, true));
static_assert(!PublicLink(L"https://tyrant-yun.github.io/AskSolver/", true, true, false));
static_assert(!PublicLink(L"https://tyrant-yun.github.io/AskSolver/?x", true, true, true));
static_assert(!PublicLink(L"https://github.com/tyRant-yun/AskSolver/", true, true, true));
static_assert(PublicLink(L"https://github.com/tyRant-yun/AskSolver", true, true, true));
static_assert(PublicLink(L"https://discord.gg/zXvZ8qUN7u", true, true, true));
static_assert(!PublicLink(L"https://discord.gg/other", true, true, true));
static_assert(!PublicLink(L"https://discord.gg/zXvZ8qUN7u", true, true, false));
static_assert(!PublicLink(L"https://discord.gg/zXvZ8qUN7u", false, true, true));
static_assert(!PublicLink(L"https://github.com/tyRant-yun/AskSolver", true, false, true));
static_assert(ExportType("asksolver-diagnostics.json", "application/json"));
static_assert(!ExportType("../asksolver-diagnostics.json", "application/json"));
static_assert(!ExportType("asksolver-diagnostics.json", "text/html"));
static_assert(ExportType("AskSolver-6max-BTN-BB-100bb.json", "application/json"));
static_assert(!ExportType("AskSolver-HU-../100bb.json", "application/json"));
static_assert(!ExportType("asksolver-hands-backup.json", "text/html"));

}  // namespace workbench
