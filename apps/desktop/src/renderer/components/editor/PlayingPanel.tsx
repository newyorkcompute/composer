import type { Project, StoreAction } from "@composer/song";
import type { useDrumPads } from "@/hooks/useDrumPads";
import type { SoftwareKeyboardState } from "@/hooks/useSoftwareKeyboard";
import { DrumPads } from "./DrumPads";
import { SoftwareKeyboard } from "./SoftwareKeyboard";

/**
 * What the letters play: pads on a drum track, and otherwise a piano. The pads are beside
 * the steps while those are open, so each place shows them only in its turn.
 */
export function PlayingPanel({
  place,
  project,
  keyboard,
  drums,
  showsSteps,
  onAddMidiTrack,
  dispatch,
}: Pick<ReturnType<typeof useDrumPads>, "drums" | "showsSteps"> & {
  place: "beside-steps" | "bottom";
  project: Project;
  keyboard: SoftwareKeyboardState;
  onAddMidiTrack: () => void;
  dispatch: (action: StoreAction) => void;
}) {
  const isBesideSteps = place === "beside-steps";
  if (!keyboard.open || isBesideSteps !== showsSteps) return null;
  if (!drums) return <SoftwareKeyboard keyboard={keyboard} onAddMidiTrack={onAddMidiTrack} />;
  return (
    <DrumPads
      {...drums}
      project={project}
      keyboard={keyboard}
      isBesideSteps={isBesideSteps}
      dispatch={dispatch}
    />
  );
}
