import { NavLink } from "react-router-dom";
import s from "./Play.module.css";
import { ClientUpdateNotice } from "./ClientUpdateNotice";
import { ProductAppearanceToggle } from "../../app/product-appearance";
export function ProductNav({ children }: React.PropsWithChildren) {
  return (
    <>
      <header className={s.nav}>
        <a className={s.brand} href="/play">
          riverline
        </a>
        <nav aria-label="主导航">
          <NavLink to="/play">练习</NavLink>
          <NavLink to="/solver/real">研究</NavLink>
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
