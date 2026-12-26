// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  Dialog,
  DialogBackdrop,
  DialogContent,
  DialogTitle,
} from "@composer/ui/components/dialog";
import type { MusicFinetune } from "../../../shared/music-finetune-schema";
import { SoundProfilesSection } from "./SoundProfilesSection";

const ownedProfile: MusicFinetune = {
  id: "ft-1",
  name: "Analog Warmth",
  primaryGenre: "Synthwave",
  tags: ["warm", "analog"],
  visibility: "private",
  status: "completed",
  createdBy: "self",
  createdAt: "2026-01-01T00:00:00Z",
};

function setupComposerFinetunesMock(profiles: MusicFinetune[] = [ownedProfile]) {
  let currentProfiles = [...profiles];
  const deleteMock = vi.fn().mockImplementation(async (id: string) => {
    currentProfiles = currentProfiles.filter((profile) => profile.id !== id);
    return { ok: true };
  });
  const clearSelectionMock = vi.fn().mockResolvedValue({ ok: true });

  window.composer = {
    music: {
      finetunes: {
        list: vi.fn().mockImplementation(async () => ({
          finetunes: currentProfiles,
          hasMore: false,
        })),
        get: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        delete: deleteMock,
        getSelection: vi.fn().mockResolvedValue({
          finetuneId: "ft-1",
          strength: 0.7,
        }),
        setSelection: vi.fn().mockResolvedValue({ ok: true }),
        clearSelection: clearSelectionMock,
        cancel: vi.fn(),
      },
    },
  } as unknown as typeof window.composer;

  return { deleteMock, clearSelectionMock };
}

describe("SoundProfilesSection delete confirmation", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("opens an AlertDialog instead of window.confirm and deletes only when confirmed", async () => {
    const user = userEvent.setup();
    const windowConfirmSpy = vi.spyOn(window, "confirm");
    const { deleteMock, clearSelectionMock } = setupComposerFinetunesMock();

    render(<SoundProfilesSection enabled onAddKey={vi.fn()} />);

    const deleteButton = await screen.findByRole("button", {
      name: "Delete Analog Warmth",
    });
    await user.click(deleteButton);

    const dialog = await screen.findByRole("alertdialog", {
      name: 'Delete "Analog Warmth"?',
    });
    expect(dialog).toHaveAccessibleDescription("This cannot be undone.");
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
    expect(windowConfirmSpy).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    });
    expect(deleteMock).not.toHaveBeenCalled();
    expect(deleteButton).toHaveFocus();

    await user.click(deleteButton);
    await screen.findByRole("alertdialog", {
      name: 'Delete "Analog Warmth"?',
    });
    await user.click(screen.getByRole("button", { name: "Delete profile" }));

    await waitFor(() => {
      expect(deleteMock).toHaveBeenCalledWith("ft-1");
    });
    expect(clearSelectionMock).toHaveBeenCalledTimes(1);
    expect(windowConfirmSpy).not.toHaveBeenCalled();
  });

  it("closes only the nested AlertDialog on Escape while keeping the parent settings Dialog open", async () => {
    const user = userEvent.setup();
    const onParentOpenChange = vi.fn();
    const { deleteMock } = setupComposerFinetunesMock();

    render(
      <Dialog open onOpenChange={onParentOpenChange}>
        <DialogBackdrop />
        <DialogContent>
          <DialogTitle>Settings</DialogTitle>
          <SoundProfilesSection enabled onAddKey={vi.fn()} />
        </DialogContent>
      </Dialog>,
    );

    const deleteButton = await screen.findByRole("button", {
      name: "Delete Analog Warmth",
    });
    await user.click(deleteButton);

    await screen.findByRole("alertdialog", {
      name: 'Delete "Analog Warmth"?',
    });
    await user.keyboard("{Escape}");

    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    });
    expect(screen.getByRole("dialog", { name: "Settings" })).toBeInTheDocument();
    expect(onParentOpenChange).not.toHaveBeenCalled();
    expect(deleteMock).not.toHaveBeenCalled();
    expect(deleteButton).toHaveFocus();
  });
});
