"use client";

import { memo, useState } from "react";

import { BrowserPages } from "@/components/ui/editor-chrome";
import { LoopBrowserPanel } from "./LoopBrowserPanel";
import { SpliceBrowserPanel } from "./SpliceBrowserPanel";

/** Memoized so that zooming the arrangement does not redraw it. */
export const BrowserPanel = memo(function BrowserPanel({ active }: { active: boolean }) {
  const [source, setSource] = useState<"files" | "splice">("files");
  return (
    <BrowserPages
      label="Where to look for sounds"
      value={source}
      onValueChange={setSource}
      pages={[
        {
          value: "files",
          label: "My samples",
          content: <LoopBrowserPanel active={active && source === "files"} />,
        },
        {
          value: "splice",
          label: "Splice",
          content: <SpliceBrowserPanel active={active && source === "splice"} />,
        },
      ]}
    />
  );
});
