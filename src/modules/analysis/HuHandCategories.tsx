import { formatProbability } from "./probability-display";
import { studyTerm, studyText } from "../../i18n/study-copy";
import { useMemo, useState, type ReactNode } from "react";
import { classifyCombo, madeLabels, drawLabels } from "./hand-classification";
import type { ResultRow } from "./ResultViews";
type Props = {
  rows: ResultRow[];
  board: string[];
  scope?: string;
  initialCategory?: string;
  onClearScope: () => void;
  render: (rows: ResultRow[], label: string) => ReactNode;
};
export function HuHandCategories({
  rows,
  board,
  scope,
  initialCategory,
  onClearScope,
  render,
}: Props) {
  const [picked, setPicked] = useState<string | undefined>(initialCategory);
  const [page, setPage] = useState(0);
  const pageSize = 18;
  const { categories, mass } = useMemo(() => {
    const store = new Map<string, ResultRow[]>();
    let mass = 0;
    for (const row of rows) {
      if (
        (row.conditionalProbability ?? 0) <= 0 ||
        (scope && row.hand !== scope)
      )
        continue;
      const tag = classifyCombo(row.combo, board);
      if (!tag) continue;
      mass += row.conditionalProbability!;
      for (const label of [tag.made, ...tag.draws]) {
        const group = store.get(label) ?? [];
        group.push(row);
        store.set(label, group);
      }
    }
    return { categories: store, mass };
  }, [rows, board, scope]);
  const selected = picked ? categories.get(picked) : undefined;
  if (selected && picked) {
    const sorted = [...selected].sort(
      (a, b) =>
        (b.conditionalProbability ?? 0) - (a.conditionalProbability ?? 0) ||
        a.combo.localeCompare(b.combo),
    );
    const last = Math.max(0, Math.ceil(sorted.length / pageSize) - 1),
      current = Math.min(page, last);
    return (
      <>
        <div className="hu-category-bar">
          <button
            onClick={() => {
              setPicked(undefined);
              setPage(0);
            }}
          >{studyText("backToHandClasses")}</button>
          <b>
            {studyTerm(picked)} · {selected.length}{studyText("hands2")}</b>
        </div>
        {render(
          sorted.slice(pageSize * current, pageSize * (current + 1)),
          picked,
        )}
        {last > 0 && (
          <div className="hu-category-bar">
            <button
              disabled={current === 0}
              onClick={() => setPage(current - 1)}
            >{studyText("previousPage")}</button>
            <span>
              {current + 1}/{last + 1}
            </span>
            <button
              disabled={current === last}
              onClick={() => setPage(current + 1)}
            >{studyText("nextPage")}</button>
          </div>
        )}
      </>
    );
  }
  const group = (name: string, labels: readonly string[]) => {
    const entries = labels.filter((l) => categories.has(l));
    return (
      entries.length > 0 && (
        <section className="hu-category-group" aria-label={name}>
          <b>{name}</b>
          <div>
            {entries.map((label) => {
              const combos = categories.get(label)!;
              const share =
                combos.reduce(
                  (s, r) => s + (r.conditionalProbability ?? 0),
                  0,
                ) / mass;
              return (
                <button
                  key={label}
                  aria-label={studyText("view2") + studyTerm(label) + studyText("combos3")}
                  onClick={() => {
                    setPicked(label);
                    setPage(0);
                  }}
                >
                  <strong>{studyTerm(label)}</strong>
                  <span>
                    {formatProbability(share,{digits:1})} · {combos.length}{studyText("hands2")}</span>
                </button>
              );
            })}
          </div>
        </section>
      )
    );
  };
  return (
    <>
      <div className="hu-category-bar">
        <b>{scope ? scope + studyText("handClasses") : studyText("handClasses2")}</b>
        {scope && <button onClick={onClearScope}>{studyText("viewFullRange")}</button>}
      </div>
      {mass > 0 ? (
        <>
          {group(studyText("madeHands"), [...madeLabels].reverse())}
          {board.length < 5 && group(studyText("draws"), drawLabels)}
          <p className="hu-preflop-note">
            {scope ? studyText("sharesAreRelativeToTheSelectedHandClass") : studyText("sharesAreRelativeToTheVisibleRange")}
            {board.length < 5 ? studyText("drawsCanOverlapMadeHands") : ""}
          </p>
        </>
      ) : (
        <p className="hu-preflop-note">{studyText("noHandsAvailableToClassify")}</p>
      )}
    </>
  );
}
