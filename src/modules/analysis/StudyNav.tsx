import type { ReactNode } from "react";
import { ClientUpdateNotice } from "../play/ClientUpdateNotice";

export function StudyNav({
  children,
  onLeave,
  openStudio,
  referenceOnly,
}: {
  children: ReactNode;
  onLeave?: () => void;
  openStudio?: () => void;
  referenceOnly?: boolean;
}) {
  return (
    <>
      <header className="hu-product-nav">
        <a href="/solver/real" className="hu-product-brand">
          riverline
        </a>
        <nav aria-label="主导航">
          <a href="/solver/real" aria-current="page">
            研究
          </a>
          <a href="/play" onClick={onLeave}>
            练习
          </a>
          {!referenceOnly && (
            <a
              href="/ranges"
              onClick={(e) => {
                if (openStudio && !e.ctrlKey && !e.metaKey) {
                  e.preventDefault();
                  openStudio();
                }
              }}
            >
              Range Studio
            </a>
          )}
        </nav>
        <div className="hu-nav-controls">{children}</div>
      </header>
      <ClientUpdateNotice />
    </>
  );
}
