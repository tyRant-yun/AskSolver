// Stream public prose only. A suffix which could grow into the configured
// secret or the layout fence has to wait for another delta. The caller checks
// the full secret first, including when already throttling display updates.
function pendingPrefix(full: string, token: string) {
  const start = Math.max(0, full.length - token.length + 1);
  for (let i = start; i < full.length; i++) {
    if (full[i] === token[0] && token.startsWith(full.slice(i)))
      return full.length - i;
  }
  return 0;
}

const fence = "```asksolver-ui";
export function visibleDraft(full: string, credential: string) {
  // Stream prose. Defer code fences and possible unlabelled control objects
  // to the final-answer parser so a malformed UI block cannot flash on screen.
  const marker = full.search(/\x60{3}|^[ \t]*\x60?\{/m);
  // Lower-case only the ASCII delimiter candidate; a Unicode case expansion
  // elsewhere must not change UTF-16 offsets into the actual public text.
  const suffix = full
    .slice(-fence.length)
    .replace(/[A-Z]/g, (v) => v.toLowerCase());
  const hold = Math.max(
    pendingPrefix(full, credential),
    pendingPrefix(suffix, fence),
  );
  let end = Math.min(
    16000,
    marker < 0 ? full.length : marker,
    full.length - hold,
  );
  const last = full.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end--;
  return full.slice(0, end);
}
