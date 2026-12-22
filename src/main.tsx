import { DesktopUpdates } from "./app/DesktopUpdates";
import React from "react";
import ReactDOM from "react-dom/client";
import {
  createBrowserRouter,
  Navigate,
  RouterProvider,
  useLocation,
} from "react-router-dom";
import { handStudyUrl } from "./modules/analysis/study-routing";
import { PlayPage } from "./modules/play/PlayPage";

import { RangeStudio } from "./modules/analysis/RangeStudio";
import { RealAnalysisPage } from "./modules/analysis/RealAnalysisPage";

import { ProductAppearanceProvider } from "./app/product-appearance";
import { ProductShell } from "./app/ProductShell";

import "./styles/global.css";
import "./modules/analysis/hu-workspace.css";
import "./styles/coral-theme.css";
import "./modules/analysis/research-studio.css";
import "./modules/analysis/study-input.css";
import "./styles/product-workspace.css";

const router = createBrowserRouter([
  {
    element: <ProductShell />,
    children: [
      { path: "/", element: <Navigate to="/play" replace /> },
      { path: "/solver/real/range-studio", element: <RangeStudio /> },
      { path: "/ranges", element: <LegacyRangeStudioRoute /> },
      { path: "/play", element: <PlayPage /> },
      { path: "/hands", element: <LegacyHandRoute /> },
      { path: "/solver/real", element: <RealAnalysisPage /> },
      { path: "/solver", element: <OldSolverRoute /> },
      { path: "/legacy", element: <Navigate to="/solver/real" replace /> },
      // Retired teaching, prototype and review pages no longer mount their old shell.
      { path: "/review", element: <LegacyHandRoute /> },
      { path: "*", element: <Navigate to="/solver/real" replace /> },
    ],
  },
]);
function LegacyRangeStudioRoute() {
  const { search, hash, state } = useLocation();
  return (
    <Navigate
      to={"/solver/real/range-studio" + search + hash}
      state={state}
      replace
    />
  );
}
function OldSolverRoute() {
  const location = useLocation();
  return <Navigate to={`/solver/real${location.search}`} replace />;
}
function LegacyHandRoute() {
  const location = useLocation();
  return <Navigate replace to={handStudyUrl(location.search)} />;
}
ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ProductAppearanceProvider>
      <RouterProvider router={router} />
      <DesktopUpdates />
    </ProductAppearanceProvider>
  </React.StrictMode>,
);
