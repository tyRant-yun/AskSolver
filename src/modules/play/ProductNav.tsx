import { NavLink } from "react-router-dom";
import s from "./Play.module.css";
import { ClientUpdateNotice } from "./ClientUpdateNotice";
import { ProductAppearanceToggle } from "../../app/product-appearance";
export function ProductNav({
  children,
  onLeaveStudy,
}: React.PropsWithChildren<{ onLeaveStudy?: () => void }>) {
  return (
    <>
      <header className={s.nav}>
        <a className={s.brand} href="/play">
          riverline
        </a>
        <nav aria-label="主导航">
          <NavLink to="/play" onClick={onLeaveStudy}>
            练习
          </NavLink>
          <NavLink to="/solver/real">研究</NavLink>
          <NavLink
            to="/ranges"
            onClick={onLeaveStudy}
            state={onLeaveStudy ? { fromEditor: true } : null}
          >
            Range Studio
          </NavLink>
        </nav>
        <div className="product-appearance-slot">
          {children}
          <ProductAppearanceToggle />
        </div>
      </header>
      <ClientUpdateNotice />
    </>
  );
}
