import type { ReactNode } from "react";
/** Shared strategy layout. Cell readability takes precedence over fitting viewport height. */
export function StudyLayout({
  children,
  wide = false,
}: {
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className={`study-grid${wide ? " study-grid-wide" : ""}`}>
      {children}
    </div>
  );
}
