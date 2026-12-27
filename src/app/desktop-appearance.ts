import { z } from "zod";

const theme = z.enum(["porcelain", "obsidian", "coral"]);
const reply = z.strictObject({
  mode: z.enum(["ready", "backup", "offline"]),
  theme,
});
export type DesktopTheme = z.infer<typeof theme>;
export type DesktopThemeReply = z.infer<typeof reply>;

export function isDesktopAppearance() {
  return (
    typeof document !== "undefined" &&
    !!document.querySelector('script[src="/host.js"]')
  );
}

async function request(id?: DesktopTheme, signal?: AbortSignal) {
  if (!isDesktopAppearance()) throw Error("DESKTOP_UNAVAILABLE");
  signal?.throwIfAborted();
  const timeout = AbortSignal.timeout(5000);
  const response = await fetch("/_host/desktop", {
    method: "POST",
    mode: "same-origin",
    cache: "no-store",
    redirect: "error",
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(id ? { op: "set-theme", id } : { op: "theme" }),
  });
  if (!response.ok)
    throw Error(
      response.status === 409 ? "THEME_READ_ONLY" : "THEME_UNAVAILABLE",
    );
  const value = reply.parse(await response.json());
  signal?.throwIfAborted();
  if (id && (value.mode !== "ready" || value.theme !== id))
    throw Error("THEME_NOT_SAVED");
  return value;
}

let tail = Promise.resolve();

// A late initial read has no authority over a newer user choice. Callers
// ignore AbortError and keep their current selection.
export async function readDesktopTheme(
  signal?: AbortSignal,
): Promise<DesktopThemeReply> {
  const started = tail;
  await started;
  if (started !== tail)
    throw new DOMException("Theme superseded", "AbortError");
  try {
    return await request(undefined, signal);
  } finally {
    if (started !== tail)
      throw new DOMException("Theme superseded", "AbortError");
  }
}

// Serialize within the window. A failed or cancelled write does not block the next.
// The returned receipt belongs to this choice, not necessarily the last click.
export async function saveDesktopTheme(
  next: DesktopTheme,
  signal?: AbortSignal,
): Promise<DesktopThemeReply> {
  signal?.throwIfAborted();
  const id = theme.parse(next);
  const save = tail.then(() => request(id, signal));
  tail = save.then(
    () => {},
    () => {},
  );
  return save;
}
