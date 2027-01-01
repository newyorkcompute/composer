"use client";

import { useEffect, useState } from "react";

import { SunlightPicture } from "@/components/sunlight/SunlightPicture";

/** With the second the notes take to come to rest, under the five after which motion needs a pause button. */
const MOVING_MS = 3900;

/** The home page's picture, in the space under the form. Its notes rise for a moment, then rest. */
export function SignInPicture() {
  const [isMoving, setIsMoving] = useState(false);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const start = setTimeout(() => setIsMoving(true));
    const rest = setTimeout(() => setIsMoving(false), MOVING_MS);
    return () => {
      clearTimeout(start);
      clearTimeout(rest);
    };
  }, []);

  return (
    <div className="sign-in-picture">
      <SunlightPicture isMoving={isMoving} />
    </div>
  );
}
