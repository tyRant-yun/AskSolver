import type { ReactNode } from "react";
import { ClientUpdateNotice } from "../play/ClientUpdateNotice";

export function StudyNav({
  children,
  onLeave,
}: {
  children: ReactNode;
  onLeave?: () => void;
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
        </nav>
        <div className="hu-nav-controls">{children}</div>
      </header>
      <ClientUpdateNotice />
    </>
  );
}
