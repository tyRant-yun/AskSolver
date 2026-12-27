// Startup-only reminders must not interrupt a live solve or editing, nor stack dialogs.
export function mayShowStartupPrompt() {
  return document.visibilityState === "visible" &&
    location.pathname !== "/play" &&
    !document.querySelector('dialog[open], .as-notice-panel, [data-solve-active="true"]') &&
    !document.activeElement?.matches('input, textarea, select, [contenteditable="true"]');
}

// Window bounds prevent a slow or later poll from interrupting active research.
export const startupPromptWindowMs = 45_000;
