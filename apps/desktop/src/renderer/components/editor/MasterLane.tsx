"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";

/** The curves of the whole mix, below everything that plays into it. It comes into view when it opens. */
export function MasterLane({
  trackRowHeight,
  children,
}: {
  trackRowHeight: number;
  children: ReactNode;
}) {
  const laneRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const scroller = laneRef.current?.closest(".editor-clip-scroll-wrap");
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  }, []);
  return (
    <div
      ref={laneRef}
      className="editor-clip-row has-automation-lane"
      style={{ "--clip-row-height": `${trackRowHeight}px` }}
    >
      {children}
    </div>
  );
}
