/** Both icons stay in one place, so that they fade into each other. */
export function PlayPauseIcon({ isPlaying }: { isPlaying: boolean }) {
  return (
    <span aria-hidden className="grid">
      <FadingIcon path="M4 2.5v11l9.5-5.5z" isShown={!isPlaying} />
      <FadingIcon path="M3.5 2.5h3v11h-3zM9.5 2.5h3v11h-3z" isShown={isPlaying} />
    </span>
  );
}

function FadingIcon({ path, isShown }: { path: string; isShown: boolean }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="currentColor"
      className="size-4 [grid-area:1/1] transition-[opacity,filter,scale] duration-300 ease-[cubic-bezier(0.2,0,0,1)] data-hidden:scale-25 data-hidden:opacity-0 data-hidden:blur-xs motion-reduce:scale-100! motion-reduce:blur-none!"
      data-hidden={isShown ? undefined : ""}
    >
      <path d={path} />
    </svg>
  );
}
