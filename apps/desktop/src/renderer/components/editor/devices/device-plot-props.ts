import type { TrackInsertOf, TrackInsertParams, TrackInsertType } from "@composer/song/track-inserts";

/** What the picture of a device gets, to show its settings and to change them. */
export interface DevicePlotProps<T extends TrackInsertType> {
  insert: TrackInsertOf<T>;
  disabled: boolean;
  onBegin: () => void;
  onPreview: (change: Partial<TrackInsertParams<T>>) => void;
  /** Without a change, keeps what is being previewed. */
  onCommit: (change?: Partial<TrackInsertParams<T>>) => void;
  onCancel: () => void;
}
