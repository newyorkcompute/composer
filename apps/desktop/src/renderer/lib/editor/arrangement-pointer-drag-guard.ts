type ArrangementHorizontalZoomSink = {
  finalizePreview: () => void;
};

let horizontalZoomSink: ArrangementHorizontalZoomSink | null = null;
let pointerDragDepth = 0;

export function registerArrangementHorizontalZoomSink(
  sink: ArrangementHorizontalZoomSink | null,
): void {
  horizontalZoomSink = sink;
}

export function beginArrangementPointerDrag(): void {
  horizontalZoomSink?.finalizePreview();
  pointerDragDepth += 1;
}

export function endArrangementPointerDrag(): void {
  pointerDragDepth = Math.max(0, pointerDragDepth - 1);
}

export function isArrangementPointerDragActive(): boolean {
  return pointerDragDepth > 0;
}