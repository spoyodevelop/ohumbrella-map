import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import "./index.css";
import App from "./App.tsx";
import { trackTaggedClicks } from "./lib/analytics";
import { initClientMonitoring } from "./lib/monitoring";
import { AppErrorBoundary } from "./components/site/AppErrorBoundary";

initClientMonitoring();
trackTaggedClicks();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AppErrorBoundary>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </AppErrorBoundary>
  </StrictMode>,
);
