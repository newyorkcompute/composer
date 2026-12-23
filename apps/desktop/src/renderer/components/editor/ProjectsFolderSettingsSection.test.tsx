// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ProjectsFolderSettingsSection } from "./ProjectsFolderSettingsSection";

const DEFAULT = { path: "/Users/sam/Music/Composer", isDefault: true };
const CHOSEN = { path: "/Volumes/Audio/Songs", isDefault: false };

const getProjectsFolder = vi.fn();
const chooseProjectsFolder = vi.fn();
const resetProjectsFolder = vi.fn();

describe("ProjectsFolderSettingsSection", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    getProjectsFolder.mockResolvedValue(DEFAULT);
    window.composer = {
      settings: { getProjectsFolder, chooseProjectsFolder, resetProjectsFolder },
    } as never;
  });

  it("changes the folder and goes back to the default", async () => {
    const user = userEvent.setup();
    render(<ProjectsFolderSettingsSection />);
    await screen.findByText(DEFAULT.path);
    expect(screen.queryByRole("button", { name: "Use default" })).not.toBeInTheDocument();

    chooseProjectsFolder.mockResolvedValue(CHOSEN);
    await user.click(screen.getByRole("button", { name: "Change…" }));
    await screen.findByText(CHOSEN.path);

    resetProjectsFolder.mockResolvedValue(DEFAULT);
    await user.click(screen.getByRole("button", { name: "Use default" }));
    await screen.findByText(DEFAULT.path);
  });

  it("keeps the folder when the user cancels or the change fails", async () => {
    const user = userEvent.setup();
    render(<ProjectsFolderSettingsSection />);
    await screen.findByText(DEFAULT.path);

    chooseProjectsFolder.mockResolvedValueOnce(null);
    await user.click(screen.getByRole("button", { name: "Change…" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    chooseProjectsFolder.mockRejectedValueOnce(new Error("EACCES"));
    await user.click(screen.getByRole("button", { name: "Change…" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not change the projects folder.",
    );
    expect(screen.getByText(DEFAULT.path)).toBeInTheDocument();
  });

  it("says so when the folder can't be loaded", async () => {
    getProjectsFolder.mockRejectedValue(new Error("IPC failed"));
    render(<ProjectsFolderSettingsSection />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not load the projects folder.",
    );
  });
});
