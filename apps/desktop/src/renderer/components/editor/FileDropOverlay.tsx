"use client";

export function FileDropOverlay({ visible }: { visible: boolean }) {
  if (!visible) return null;
  return (
    <div className="editor-file-drop-overlay" aria-hidden>
      <div className="editor-file-drop-message">Drop MIDI or audio to import</div>
    </div>
  );
}
