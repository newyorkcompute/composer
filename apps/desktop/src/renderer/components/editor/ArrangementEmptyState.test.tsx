// @vitest-environment jsdom
import "../../../test/setup-react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createEmptyAudioTrack, EMPTY_PROJECT, type Project } from "@composer/song";
import { ArrangementEmptyState } from "./ArrangementEmptyState";

let project: Project = EMPTY_PROJECT;
vi.mock("@/hooks/useProjectStore", () => ({ useProjectContent: () => ({ project }) }));

describe("ArrangementEmptyState", () => {
  it("offers to import audio while there are no tracks", () => {
    const onImportAudio = vi.fn();
    render(<ArrangementEmptyState onImportAudio={onImportAudio} />);

    expect(screen.getByText("Drop in audio")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Choose a file…" }));
    expect(onImportAudio).toHaveBeenCalledOnce();
  });

  it("goes away with the first track", () => {
    project = { ...EMPTY_PROJECT, tracks: [createEmptyAudioTrack("Audio")] };
    render(<ArrangementEmptyState onImportAudio={vi.fn()} />);
    expect(screen.queryByText("Drop in audio")).toBeNull();
  });
});
