// @vitest-environment jsdom
import "../../../test/setup-react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createEmptyAudioTrack, EMPTY_PROJECT, type Project } from "@composer/song";
import { mockComposerApi } from "../../../test/composer-api";
import { ArrangementEmptyState } from "./ArrangementEmptyState";

let project: Project = EMPTY_PROJECT;
let openAnotherSong: () => void;
const openLastProject = vi.fn();
vi.mock("@/hooks/useProjectStore", () => ({
  useProjectContent: () => ({ project }),
  useProjectStoreMeta: () => {
    const [projectGeneration, setProjectGeneration] = useState(1);
    openAnotherSong = () => setProjectGeneration((generation) => generation + 1);
    return { openLastProject, projectGeneration };
  },
}));

describe("ArrangementEmptyState", () => {
  beforeEach(() => {
    window.composer = mockComposerApi();
  });

  it("offers to import audio while there are no tracks", () => {
    const onImportAudio = vi.fn();
    render(<ArrangementEmptyState onImportAudio={onImportAudio} />);

    expect(screen.getByText("Drop in audio")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Choose a file…" }));
    expect(onImportAudio).toHaveBeenCalledOnce();
  });

  it("leads back to the last song, once there is one", async () => {
    window.composer = mockComposerApi({ projects: { getLastName: async () => "Rainy" } });
    render(<ArrangementEmptyState onImportAudio={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Open “Rainy”" }));
    expect(openLastProject).toHaveBeenCalledOnce();
  });

  it("names the next song after another empty song opens", async () => {
    const getLastName = vi.fn().mockResolvedValueOnce("Rainy").mockResolvedValueOnce("Sunny");
    window.composer = mockComposerApi({ projects: { getLastName } });
    render(<ArrangementEmptyState onImportAudio={vi.fn()} />);
    await screen.findByRole("button", { name: "Open “Rainy”" });
    act(() => openAnotherSong());
    await screen.findByRole("button", { name: "Open “Sunny”" });
  });

  it("goes away with the first track", () => {
    project = { ...EMPTY_PROJECT, tracks: [createEmptyAudioTrack("Audio")] };
    render(<ArrangementEmptyState onImportAudio={vi.fn()} />);
    expect(screen.queryByText("Drop in audio")).toBeNull();
  });
});
