/** Legacy hand links retain their exact hand, decision, report and list filters. */
export function handStudyUrl(search: string) {
  const params = new URLSearchParams(search);
  if (!params.has("hand")) params.set("records", "1");
  params.delete("resume");
  return `/solver/real?${params}`;
}
export function initialStudyPhase(search: string): "preflop" | "postflop" {
  const params = new URLSearchParams(search);
  return ["case", "session", "study", "source", "job", "new", "hand"].some(
    (k) => params.has(k),
  )
    ? "postflop"
    : "preflop";
}
