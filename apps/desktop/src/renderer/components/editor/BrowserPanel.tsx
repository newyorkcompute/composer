"use client";

import { memo, useState } from "react";

import { EditorButton } from "@/components/ui/editor-chrome";
import { LoopBrowserPanel } from "./LoopBrowserPanel";
import { SpliceBrowserPanel } from "./SpliceBrowserPanel";

const SOURCES = [
  { id: "files", label: "My samples" },
  { id: "splice", label: "Splice" },
] as const;

/** Memoized so that zooming the arrangement does not redraw it. */
export const BrowserPanel = memo(function BrowserPanel({ active }: { active: boolean }) {
  const [source, setSource] = useState<(typeof SOURCES)[number]["id"]>("files");
  return (
    <>
      <div className="editor-browser-sources" role="group" aria-label="Where to look for sounds">
        {SOURCES.map(({ id, label }) => (
          <EditorButton
            key={id}
            editor="browser-chip"
            active={source === id}
            aria-pressed={source === id}
            onClick={() => setSource(id)}
          >
            {label}
          </EditorButton>
        ))}
      </div>
      {/* Both stay, so a search is still there on the way back. */}
      <div className="editor-browser-source" hidden={source !== "files"}>
        <LoopBrowserPanel active={active && source === "files"} />
      </div>
      <div className="editor-browser-source" hidden={source !== "splice"}>
        <SpliceBrowserPanel active={active && source === "splice"} />
      </div>
    </>
  );
});
