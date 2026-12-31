"use client";

import { useEffect, useRef } from "react";
import { drawSunlight, type Sunlight } from "./draw-sunlight";
import sunlight from "./sunlight.webp";

/** Someone with a laptop at a sunlit wall, drawn in dots, with notes rising from it. Only decoration. */
export function SunlightPicture({ isMoving }: { isMoving: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef<Sunlight>(undefined);
  const shouldMove = useRef(isMoving);

  useEffect(() => {
    shouldMove.current = isMoving;
    drawing.current?.setMoving(isMoving);
  }, [isMoving]);

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const picture = new Image();
    picture.onload = () => {
      drawing.current = drawSunlight(element, picture);
      drawing.current.setMoving(shouldMove.current);
      element.dataset.ready = "";
    };
    picture.src = sunlight.src;
    return () => {
      picture.onload = null;
      drawing.current?.stop();
      drawing.current = undefined;
    };
  }, []);

  return <canvas ref={canvas} aria-hidden className="sunlight" />;
}
