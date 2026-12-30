"use client";

import { SelectField } from "@composer/ui/components/select-field";
import { sidechainChoices, type Track } from "@composer/song";
import { insertLabel, sidechainTrackIdOf, type TrackInsert } from "@composer/song/track-inserts";

const NO_TRACK = "none";

/** Which other track a device listens to, such as a kick drum that makes it duck. */
export function SidechainField({
  channelId,
  insert,
  tracks,
  disabled,
  hint,
  onChange,
}: {
  channelId: string;
  insert: TrackInsert;
  tracks: readonly Track[];
  disabled: boolean;
  hint: string;
  onChange: (trackId: string | undefined) => void;
}) {
  const possible = sidechainChoices(tracks, channelId);
  const currentId = sidechainTrackIdOf(insert);
  const current = tracks.find(({ id }) => id === currentId);
  // A song that was edited elsewhere can have one that isn't possible, to take away here.
  const choices = !current || possible.includes(current) ? possible : [...possible, current];
  return (
    <div className="flex items-center gap-2 text-xs">
      <span className="text-muted-foreground">Sidechain</span>
      <SelectField
        size="sm"
        className="min-w-0 flex-1"
        value={currentId ?? NO_TRACK}
        disabled={disabled}
        onValueChange={(value) => onChange(value === NO_TRACK ? undefined : value)}
        aria-label={`Track that ${insertLabel(insert)} listens to`}
        title={hint}
      >
        <option value={NO_TRACK}>None</option>
        {currentId !== undefined && !current ? <option value={currentId}>Deleted track</option> : null}
        {choices.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </SelectField>
    </div>
  );
}
