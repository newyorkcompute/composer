// @vitest-environment jsdom
import "../../test/setup-react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AgentStatus } from "../../shared/agent-chat";
import { useAgentAvailability } from "./useAgentAvailability";
import { mockComposerApi } from "../../test/composer-api";

const agentStatus = (
  providerId: AgentStatus["providerId"],
  configured: boolean,
): AgentStatus => ({
  providerId,
  modelId: null,
  effort: null,
  configured,
  paysWithCredits: false,
  providers: [],
});

describe("useAgentAvailability", () => {
  beforeEach(() => {
    window.composer = mockComposerApi();
  });

  it("starts in loading and resolves configured status on mount", async () => {
    vi.mocked(window.composer.agent.status).mockResolvedValue(agentStatus("openai", true));

    const { result } = renderHook(() => useAgentAvailability());

    expect(result.current.availability).toEqual({ status: "loading" });
    await waitFor(() => {
      expect(result.current.availability).toEqual({ status: "configured" });
    });
  });

  it("tells a chosen model without a key from having no key at all", async () => {
    vi.mocked(window.composer.agent.status).mockResolvedValueOnce(agentStatus("gemini", false));
    const { result: withoutKeys } = renderHook(() => useAgentAvailability());
    await waitFor(() => {
      expect(withoutKeys.current.availability).toEqual({ status: "not-set-up" });
    });

    vi.mocked(window.composer.agent.status).mockResolvedValue({
      ...agentStatus("gemini", false),
      providers: [{ id: "openai", configured: true, models: [] }],
    });

    const { result } = renderHook(() => useAgentAvailability());

    await waitFor(() => {
      expect(result.current.availability).toEqual({
        status: "unconfigured",
        providerId: "gemini",
      });
    });
  });

  it("asks again on focus, but not while a new model is being saved", async () => {
    vi.mocked(window.composer.agent.status).mockResolvedValue(agentStatus("openai", true));
    window.composer.settings.setChatModel = vi.fn().mockResolvedValue(agentStatus("anthropic", true));
    const { result } = renderHook(() => useAgentAvailability());
    await waitFor(() => expect(result.current.agentStatus?.providerId).toBe("openai"));

    await act(async () => {
      const selecting = result.current.selectModel({ providerId: "anthropic", modelId: "claude" } as never);
      window.dispatchEvent(new Event("focus"));
      await selecting;
    });
    expect(result.current.agentStatus?.providerId).toBe("anthropic");
    expect(window.composer.agent.status).toHaveBeenCalledOnce();

    await act(async () => void window.dispatchEvent(new Event("focus")));
    expect(window.composer.agent.status).toHaveBeenCalledTimes(2);
  });

  it("surfaces safe errors from status checks", async () => {
    vi.mocked(window.composer.agent.status).mockRejectedValue(
      new Error("Agent unavailable."),
    );

    const { result } = renderHook(() => useAgentAvailability());

    await waitFor(() => {
      expect(result.current.availability).toEqual({
        status: "error",
        message: "Agent unavailable.",
      });
    });
  });

  it("refreshes when the refresh token changes", async () => {
    vi.mocked(window.composer.agent.status).mockResolvedValue(agentStatus("openai", true));

    const { rerender } = renderHook(
      ({ refreshToken }) => useAgentAvailability(refreshToken),
      { initialProps: { refreshToken: 0 } },
    );

    await waitFor(() => {
      expect(window.composer.agent.status).toHaveBeenCalledTimes(1);
    });

    rerender({ refreshToken: 1 });

    await waitFor(() => {
      expect(window.composer.agent.status).toHaveBeenCalledTimes(2);
    });
  });

  it("keeps chat usable while it is checked again", async () => {
    vi.mocked(window.composer.agent.status).mockResolvedValueOnce(agentStatus("openai", true));
    const seen: string[] = [];
    const { result, rerender } = renderHook(
      ({ refreshToken }) => {
        const agent = useAgentAvailability(refreshToken);
        seen.push(agent.availability.status);
        return agent;
      },
      { initialProps: { refreshToken: 0 } },
    );
    await waitFor(() => expect(result.current.availability.status).toBe("configured"));

    seen.length = 0;
    vi.mocked(window.composer.agent.status).mockResolvedValueOnce(agentStatus("openai", false));
    rerender({ refreshToken: 1 });
    await waitFor(() => expect(result.current.availability.status).toBe("not-set-up"));
    expect(seen).not.toContain("loading");
  });

  it("ignores stale status responses when a newer request finishes first", async () => {
    let resolveFirst: ((value: AgentStatus) => void) | undefined;
    const first = new Promise<AgentStatus>((resolve) => {
      resolveFirst = resolve;
    });
    vi.mocked(window.composer.agent.status)
      .mockImplementationOnce(() => first)
      .mockResolvedValueOnce(agentStatus("openai", true));

    const { result, rerender } = renderHook(
      ({ refreshToken }) => useAgentAvailability(refreshToken),
      { initialProps: { refreshToken: 0 } },
    );

    rerender({ refreshToken: 1 });

    await waitFor(() => {
      expect(window.composer.agent.status).toHaveBeenCalledTimes(2);
    });
    await waitFor(() => {
      expect(result.current.availability).toEqual({ status: "configured" });
    });

    await act(async () => {
      resolveFirst?.(agentStatus(null, false));
      await first;
    });

    expect(result.current.availability).toEqual({ status: "configured" });
  });

  it("switches model without going back to loading, and keeps the old one when that fails", async () => {
    vi.mocked(window.composer.agent.status).mockResolvedValue(agentStatus("openai", true));
    const { result } = renderHook(() => useAgentAvailability());
    await waitFor(() => expect(result.current.agentStatus?.providerId).toBe("openai"));

    const choice = { providerId: "anthropic", modelId: "claude-opus-5-6" } as const;
    vi.mocked(window.composer.settings.setChatModel).mockResolvedValueOnce(
      agentStatus("anthropic", true),
    );
    await act(() => result.current.selectModel(choice));
    expect(window.composer.settings.setChatModel).toHaveBeenCalledWith(choice);
    expect(result.current.agentStatus?.providerId).toBe("anthropic");
    expect(result.current.availability).toEqual({ status: "configured" });

    vi.mocked(window.composer.settings.setChatModel).mockRejectedValueOnce(new Error("disk full"));
    await act(() => result.current.selectModel({ providerId: "gemini", modelId: "gemini-helium" }));
    expect(result.current.agentStatus?.providerId).toBe("anthropic");
    expect(result.current.selectError).toBe("Could not change the chat model.");
  });
});
