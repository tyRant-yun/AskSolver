import type { ReactNode } from "react";
/** Shared strategy layout. Cell readability takes precedence over fitting viewport height. */
export function StudyLayout({
  children,
  wide = false,
  focus = false,
}: {
  children: ReactNode;
  wide?: boolean;
  focus?: boolean;
}) {
  return (
    <div
      className={`study-grid${wide ? " study-grid-wide" : ""}${focus ? " study-grid-focus" : ""}`}
    >
      {children}
    </div>
  );
}
