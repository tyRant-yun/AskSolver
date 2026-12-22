import { NavLink } from "react-router-dom";
import s from "./Play.module.css";
import { ClientUpdateNotice } from "./ClientUpdateNotice";
import { ProductAppearanceToggle } from "../../app/product-appearance";
export function ProductNav({
  children,
  onLeaveStudy,
  onOpenStudy,
}: React.PropsWithChildren<{
  onLeaveStudy?: () => void;
  onOpenStudy?: () => void;
}>) {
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
          <NavLink
            to="/solver/real"
            onClick={(event) => {
              if (
                onOpenStudy &&
                !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey
              ) {
                event.preventDefault();
                onOpenStudy();
              }
            }}
          >
            研究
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
