// An annotation on a new input, never a handle for querying a solution.
// Old drafts only contain a bilingual description. Keep the full digest at
// the front so replacing a range or swapping seats cannot cut it in half.
const original =
  /^(?:档案到达范围|Archive reach) · ([a-f0-9]{64}) · (root|\d+(?:\.\d+)*) · ((?:[2-9TJQKA][cdhs] ){2,4}[2-9TJQKA][cdhs]) · /;
const compact =
  /^(Archive OOP\/IP ([a-f0-9]{64})\/(root|[0-9.]+…?)(?: @((?:[2-9TJQKA][cdhs]){3,5}))?)(?: · |$)/;

function bounded(text: string) {
  return text.length > 120 ? text.slice(0, 119).trimEnd() + "…" : text;
}

export function archiveHint(label: string) {
  const match = compact.exec(label);
  if (match)
    return {
      label: match[1],
      digest: match[2],
      path: match[3],
      board: match[4],
    };
}

/** Only recognize the source field of a previous custom draft. Its label
 * describes ancestry, not the current board, seat mapping or range content. */
export function archivePairLabel(source: string) {
  const [summary] = source.split("\n", 1);
  const from = original.exec(summary);
  if (from) {
    const node = "Archive OOP/IP " + from[1] + "/" + from[2];
    const board = node + " @" + from[3].replaceAll(" ", "");
    return board.length <= 120 ? board : bounded(node);
  }
  const prior =
    /^Range Studio · [^·]+ · CUSTOM · (?:manual|imported) · (.+) · 0 ante · 0 rake$/.exec(
      summary,
    );
  return prior && prior[1].length <= 120 && archiveHint(prior[1])
    ? prior[1]
    : undefined;
}

export function archiveEdit(label: string, action: string) {
  const origin = archiveHint(label);
  if (origin)
    return origin.label.length > 115
      ? origin.label
      : bounded(origin.label + " · " + action);
}
