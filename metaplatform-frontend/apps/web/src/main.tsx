import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { FoundationShell } from "./foundation/FoundationShell";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <FoundationShell state="EMPTY" message="等待上层任务入口" />
  </StrictMode>,
);
