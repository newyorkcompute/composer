// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
  createEmptyAudioTrack,
  EMPTY_PROJECT,
  createInitialStore,
  projectReducer,
  type Project,
  type TrackGroup,
} from "@composer/song";
import { GroupTracksDialog } from "./GroupTracksDialog";

const plain: Project = {
  ...EMPTY_PROJECT,
  tracks: ["Kick", "Snare", "Bass"].map((name) => ({ ...createEmptyAudioTrack(name), id: name })),
};
const { committed: grouped } = projectReducer(createInitialStore(plain), {
  type: "SAVE_TRACK_GROUP",
  group: { id: "drums", name: "Drums" },
  trackIds: ["Kick", "Snare"],
});

function show(project = plain, group: TrackGroup | null = project.groups[0] ?? null) {
  const onSave = vi.fn();
  render(
    <GroupTracksDialog
      open
      onOpenChange={vi.fn()}
      project={project}
      group={group}
      onSave={onSave}
    />,
  );
  return onSave;
}

describe("GroupTracksDialog", () => {
  it("makes a group once a track is chosen", async () => {
    const onSave = show();
    const create = screen.getByRole<HTMLButtonElement>("button", { name: "Create group" });
    expect(create.disabled).toBe(true);

    await userEvent.click(screen.getByRole("checkbox", { name: /Snare/ }));
    await userEvent.click(screen.getByRole("checkbox", { name: /Kick/ }));
    await userEvent.click(create);
    expect(onSave).toHaveBeenCalledWith({ name: "Group 1", trackIds: ["Kick", "Snare"] });
  });

  it("starts from the tracks and name of the group it edits", async () => {
    const onSave = show(grouped);
    await userEvent.click(screen.getByRole("checkbox", { name: /Kick/ }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onSave).toHaveBeenCalledWith({ name: "Drums", trackIds: ["Snare"] });
  });

  it("says which tracks another group would lose", () => {
    show(grouped, null);
    expect(screen.getAllByText("in Drums")).toHaveLength(2);
  });
});
