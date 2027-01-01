import { playWhileVisible } from "@/lib/play-while-visible";
import { ditherPicture } from "./dither";
import { drawNotes, moveNotes, startNotes, type Notes } from "./rising-notes";

const NOTE_COLORS = ["--track-0", "--track-2", "--track-1", "--track-3"];
/** Where the laptop's screen is in the picture. The notes start there. */
const LAPTOP = { x: 0.6, y: 0.69 };
/** Slow enough that more frames would look the same. */
const FRAMES_PER_SECOND = 15;
/** How long the notes take to come to rest. */
const REST_SECONDS = 1;
/** From here on the picture is beside the words, not under them, and has larger dots. */
const WIDE = 640;

export interface Sunlight {
  setMoving: (isMoving: boolean) => void;
  stop: () => void;
}

/** Draws the picture as dots at the bottom of the canvas, with notes that rise from the laptop. */
export function drawSunlight(canvas: HTMLCanvasElement, picture: HTMLImageElement): Sunlight {
  const context = canvas.getContext("2d")!;
  const lightMode = window.matchMedia("(prefers-color-scheme: light)");
  let dots: HTMLCanvasElement | undefined;
  let notes: Notes | undefined;
  let notedColumns = 0;
  let noteColors: string[] = [];
  let laptop = { x: 0, y: 0 };
  let dotSize = 1;

  const draw = () => {
    if (!dots || !notes) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.imageSmoothingEnabled = false;
    context.drawImage(dots, 0, 0, dots.width * dotSize, dots.height * dotSize);
    drawNotes(context, notes, noteColors, laptop, dotSize);
  };

  const layOut = () => {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!width || !height) return;
    const isWide = window.innerWidth >= WIDE;
    const density = window.devicePixelRatio;
    dotSize = Math.max(1, Math.round((isWide ? 2 : 1.3) * density));
    canvas.width = Math.round(width * density);
    canvas.height = Math.round(height * density);

    const styles = getComputedStyle(canvas);
    noteColors = NOTE_COLORS.map((name) => styles.getPropertyValue(name));
    const columns = Math.ceil(canvas.width / dotSize);
    const rows = Math.ceil(canvas.height / dotSize);
    const pictureRows = Math.round((columns * picture.naturalHeight) / picture.naturalWidth);
    const top = rows - pictureRows;
    dots = ditherPicture(picture, {
      columns,
      rows,
      top,
      pictureRows,
      isWide,
      isLight: lightMode.matches,
      ink: styles.getPropertyValue("--foreground"),
      fadesSides: canvas.getBoundingClientRect().left > 1,
    });
    laptop = {
      x: Math.round(columns * LAPTOP.x),
      y: Math.round(top + pictureRows * LAPTOP.y),
    };
    // Notes in the air stay there when only the colors or the height of the page change.
    if (columns !== notedColumns) {
      notedColumns = columns;
      notes = startNotes({
        dotsPerPixel: density / dotSize,
        scale: isWide ? Math.min(1, width / 590) : 0.5,
        seconds: isWide ? 11 : 6,
      });
    }
    draw();
  };

  // The picture can reach the window's edge without changing size. Its parent, with its
  // padding, is as wide as the window.
  const resize = new ResizeObserver(layOut);
  resize.observe(canvas.parentElement!, { box: "border-box" });
  lightMode.addEventListener("change", layOut);

  let pause: (() => void) | undefined;
  let isResting = false;
  /** 1 while the notes rise, and less as they come to rest. */
  let speed = 0;

  const moveOn = (seconds: number) => {
    if (isResting) speed = Math.max(0, speed - seconds / REST_SECONDS);
    if (notes) moveNotes(notes, seconds * speed);
    draw();
    if (speed > 0) return;
    pause?.();
    pause = undefined;
  };

  return {
    setMoving(isMoving) {
      isResting = !isMoving;
      if (!isMoving) return;
      speed = 1;
      pause ??= playWhileVisible(canvas, FRAMES_PER_SECOND, moveOn);
    },
    stop() {
      pause?.();
      resize.disconnect();
      lightMode.removeEventListener("change", layOut);
    },
  };
}
