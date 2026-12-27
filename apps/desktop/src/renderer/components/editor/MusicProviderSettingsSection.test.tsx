// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetMusicProviderSelectionForTest } from "@/hooks/music-provider-selection";
import { renderHook } from "@testing-library/react";
import { useMusicProviderSelection } from "@/hooks/useMusicProviderSelection";
import { MusicProviderSettingsSection } from "./MusicProviderSettingsSection";
import { mockComposerApi, STORED_KEY } from "../../../test/composer-api";

describe("MusicProviderSettingsSection", () => {
  beforeEach(() => {
    resetMusicProviderSelectionForTest();
    window.composer = mockComposerApi({
      settings: {
        getElevenLabs: vi.fn().mockResolvedValue(STORED_KEY),
        getMusicProvider: vi.fn().mockResolvedValue({
          activeProviderId: "elevenlabs",
          configuredProviderIds: ["elevenlabs"],
        }),
        setMusicProvider: vi
          .fn()
          .mockImplementation(async (activeProviderId) => ({ activeProviderId })),
      },
    });
  });

  afterEach(() => {
    resetMusicProviderSelectionForTest();
  });

  it("selects Lyria via IPC and updates the shared store", async () => {
    const user = userEvent.setup();
    const shared = renderHook(() => useMusicProviderSelection());
    render(<MusicProviderSettingsSection />);

    await waitFor(() => {
      expect(shared.result.current.hasLoaded).toBe(true);
    });

    await user.click(screen.getByRole("combobox", { name: "Music provider" }));
    await user.click(await screen.findByRole("option", { name: "Google Lyria 4" }));

    await waitFor(() => {
      expect(shared.result.current.activeProviderId).toBe("lyria");
    });
    expect(window.composer.settings.setMusicProvider).toHaveBeenCalledWith(
      "lyria",
    );
  });
});