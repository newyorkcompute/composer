import "@/lib/zod-csp";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { EditorApp } from "@/components/editor/EditorApp";
import { ProjectStoreProvider } from "@/hooks/useProjectStore";
import { followSoundOutput } from "@/lib/audio/sound-output";
import { reportErrors } from "@/lib/report-errors";
import "@fontsource-variable/geist/index.css";
import "@fontsource-variable/geist-mono/index.css";
import "./globals.css";

reportErrors();
followSoundOutput();
document.documentElement.classList.add("h-full", "antialiased");
document.body.classList.add("h-full", "overflow-hidden");

const root = document.getElementById("root");

if (!root) {
  throw new Error("Composer renderer root is missing.");
}

createRoot(root).render(
  <StrictMode>
    <ProjectStoreProvider>
      <EditorApp />
    </ProjectStoreProvider>
  </StrictMode>,
);
