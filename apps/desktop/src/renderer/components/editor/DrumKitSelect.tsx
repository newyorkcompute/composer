import type { MidiTrack, StoreAction } from "@composer/song";
import { INSTRUMENTS, isDrumKitId, type DrumKitId } from "@composer/song/instruments";
import { SelectField } from "@composer/ui/components/select-field";

const DRUM_KITS = INSTRUMENTS.filter(({ isDrumKit }) => isDrumKit);

export function DrumKitSelect({
  track,
  kit,
  dispatch,
}: {
  track: Pick<MidiTrack, "id" | "locked">;
  kit: DrumKitId;
  dispatch: (action: StoreAction) => void;
}) {
  return (
    <SelectField
      value={kit}
      disabled={track.locked}
      aria-label="Drum kit"
      onValueChange={(value) => {
        if (isDrumKitId(value)) {
          dispatch({ type: "SET_TRACK_INSTRUMENT", trackId: track.id, instrumentId: value });
        }
      }}
    >
      {DRUM_KITS.map(({ id, label }) => (
        <option key={id} value={id}>
          {label}
        </option>
      ))}
    </SelectField>
  );
}
