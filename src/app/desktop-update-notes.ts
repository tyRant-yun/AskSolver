// Keep notes strictly textual and bounded, including older bridge versions.
export function updateNotes(values: unknown, legacy: unknown): string[] {
  const clean = (value: unknown) => {
    if (typeof value !== "string") return "";
    const text = value.trim();
    if (!text || /[<>\[\]`|\p{Cc}\p{Cf}]/u.test(text) || text.includes("://"))
      return "";
    const chars = [...text];
    return chars.length > 120 ? chars.slice(0, 119).join("") + "…" : text;
  };
  const result: string[] = [];
  if (Array.isArray(values)) {
    for (const item of values.slice(0, 20)) {
      const text = clean(item);
      if (text && !result.includes(text)) result.push(text);
      if (result.length === 5) break;
    }
  }
  const fallback = clean(legacy);
  return result.length ? result : fallback ? [fallback] : [];
}
