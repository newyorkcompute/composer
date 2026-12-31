/** A window that was hidden goes on where it stopped. */
const LONGEST_FRAME_SECONDS = 0.1;

/** Calls `onFrame` with the seconds since the last frame, only while the element is on screen. */
export function playWhileVisible(
  element: Element,
  framesPerSecond: number,
  onFrame: (seconds: number) => void,
) {
  const frameMs = 1000 / framesPerSecond;
  let frame = 0;
  let last = 0;
  const tick = (now: number) => {
    frame = requestAnimationFrame(tick);
    if (now - last < frameMs - 1) return;
    onFrame(Math.min(LONGEST_FRAME_SECONDS, (now - last) / 1000));
    last = now;
  };
  const visibility = new IntersectionObserver((entries) => {
    cancelAnimationFrame(frame);
    if (!entries.at(-1)?.isIntersecting) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  });
  visibility.observe(element);
  return () => {
    visibility.disconnect();
    cancelAnimationFrame(frame);
  };
}
