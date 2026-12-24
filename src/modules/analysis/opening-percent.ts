/** Only the manual opening-bet field is denominated in percent of the pot. */
export function openingPercentList(input: string) {
  const tokens = input.split(/[,，]/).map((t) => t.trim());
  if (!tokens.every((t) => /^\d+(?:\.\d{1,2})?[%％]?$/.test(t))) return input;
  // Do not rewrite already valid request text (which can participate in identity).
  if (tokens.every((t) => t.endsWith("%")) && !input.includes("，"))
    return input;
  return tokens.map((t) => t.replace(/[%％]$/, "") + "%").join(",");
}
