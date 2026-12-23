import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./theme.css";

const queryClient = new QueryClient();

// Scroll lock (v0.6.6): CSS alone does not stop iOS Safari from
// rubber-banding the page on a drag, so swallow touchmove at the
// document level — except inside .panel-scroll panels （図鑑・
// 道具・注文・遊び方）, which scroll normally. The game itself is
// pointer-event driven, so this does not affect the joystick,
// buttons or title long-press. gesturestart covers iOS pinch
// zoom, which ignores user-scalable=no.
document.addEventListener(
  "touchmove",
  (e) => {
    if (
      e.target instanceof Element &&
      e.target.closest(".panel-scroll")
    ) {
      return;
    }
    e.preventDefault();
  },
  { passive: false },
);
document.addEventListener("gesturestart", (e) => e.preventDefault());

const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error("missing root element");
}

createRoot(rootEl).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);
