import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { EditorApp } from "@/components/editor/EditorApp";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ProjectStoreProvider } from "@/hooks/useProjectStore";
import "@fontsource-variable/geist/index.css";
import "@fontsource-variable/geist-mono/index.css";
import "./globals.css";

document.documentElement.classList.add("dark", "h-full", "antialiased");
document.body.classList.add("h-full", "overflow-hidden");

const root = document.getElementById("root");

if (!root) {
  throw new Error("Composer renderer root is missing.");
}

createRoot(root).render(
  <StrictMode>
    <TooltipProvider delayDuration={300} skipDelayDuration={0}>
      <ProjectStoreProvider>
        <EditorApp />
      </ProjectStoreProvider>
    </TooltipProvider>
  </StrictMode>,
);
