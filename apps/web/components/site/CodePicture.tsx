import type { CSSProperties } from "react";

/** As in packages/song/src/music-theory.ts. */
const NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

/** A few lines of Composer's own code, with each note in a color of the logo. */
export function CodePicture() {
  return (
    <div
      role="img"
      aria-label="Composer’s code, where the twelve notes from C to B are listed"
      className="code-picture"
    >
      <pre aria-hidden>
        <span className="text-muted-foreground">export const</span> NOTE_NAMES ={" ["}
        {NOTES.map((note, index) => (
          <span
            key={note}
            className="note"
            style={{ "--note-color": `var(--logo-${index})` } as CSSProperties}
          >
            {`\n  "${note}"`}
            <span className="text-muted-foreground">,</span>
          </span>
        ))}
        {"\n] "}
        <span className="text-muted-foreground">as const</span>;
      </pre>
    </div>
  );
}
