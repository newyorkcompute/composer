// @vitest-environment jsdom
import "../../../test/setup-react";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { UIMessage } from "ai";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { NO_COST } from "../../../shared/session-cost";
import type { AgentAvailabilityState } from "@/hooks/useAgentAvailability";
import { resetMusicProviderSelectionForTest } from "@/hooks/music-provider-selection";
import { mockComposerApi } from "../../../test/composer-api";
import { DEMO_PROJECT } from "@composer/song/demo";
import { createInitialStore } from "@composer/song/store";

const mockUseComposerChat = vi.fn();
const mockUseProjectStore = vi.fn();
const mockUseComposerBusy = vi.fn();
const mockUseAgentAvailability = vi.fn();

vi.mock("@/hooks/useComposerChat", () => ({
  useComposerChat: (...args: unknown[]) => mockUseComposerChat(...args),
}));

vi.mock("@/hooks/useProjectStore", () => ({
  useProjectStore: (...args: unknown[]) => mockUseProjectStore(...args),
}));

vi.mock("@/hooks/useComposerBusy", () => ({
  useComposerBusy: () => mockUseComposerBusy(),
}));

vi.mock("@/hooks/useAgentAvailability", () => ({
  useAgentAvailability: (...args: unknown[]) => mockUseAgentAvailability(...args),
}));

vi.mock("./CompositionPlanEditorSessionHost", () => ({
  CompositionPlanEditorSessionHost: () => null,
}));

import { ChatPanel } from "./ChatPanel";

function renderPanel(availability: AgentAvailabilityState) {
  mockUseAgentAvailability.mockReturnValue({ availability, refresh: vi.fn() });
  const onOpenSettings = vi.fn();
  render(
    <ChatPanel
      audioTarget={null}
      onAudioTargetClear={vi.fn()}
      onAudioInpaintTargetClear={vi.fn()}
      onAudioReferenceConditioningTargetClear={vi.fn()}
      onOpenSettings={onOpenSettings}
    />,
  );
  return { onOpenSettings };
}

const promptBox = () => screen.queryByRole("textbox", { name: "Composer prompt" });

function mockChat(messages: UIMessage[] = [], isBusy = false) {
  mockUseComposerChat.mockReturnValue({
    messages,
    error: undefined,
    isBusy,
    cost: NO_COST,
    sendChatMessage: vi.fn(),
    stop: vi.fn(),
    clearError: vi.fn(),
    canGoBackTo: () => false,
  });
}

describe("ChatPanel agent availability", () => {
  beforeEach(() => {
    window.composer = mockComposerApi();
    resetMusicProviderSelectionForTest();
    mockChat();
    mockUseProjectStore.mockReturnValue({
      store: createInitialStore(DEMO_PROJECT),
      dispatch: vi.fn(),
      projectGeneration: 1,
    });
    mockUseComposerBusy.mockReturnValue(false);
  });

  it("disables send while the agent is loading", () => {
    renderPanel({ status: "loading" });

    expect(promptBox()).toBeDisabled();
    expect(screen.getByText("Checking chat settings…")).toBeInTheDocument();
    expect(promptBox()).toHaveAttribute(
      "aria-describedby",
      "composer-agent-availability-message",
    );
  });

  it("asks for the chosen model's key while another model has one", async () => {
    const { onOpenSettings } = renderPanel({ status: "unconfigured", providerId: "gemini" });

    expect(promptBox()).toBeDisabled();
    expect(screen.getByText(/Add your Gemini API key in Settings/)).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "Open settings" }));
    expect(onOpenSettings).toHaveBeenCalledOnce();
  });

  it("allows send when the agent is configured", () => {
    renderPanel({ status: "configured" });
    expect(promptBox()).toBeEnabled();
  });

  it("fills an empty chat with the way to sign in, or to add a key", async () => {
    const signIn = vi.fn().mockResolvedValue(undefined);
    window.composer = mockComposerApi({
      account: { getStatus: async () => ({ isAvailable: true, email: null }), signIn },
    });
    const { onOpenSettings } = renderPanel({ status: "not-set-up" });
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Use my own API key" }));
    expect(onOpenSettings).toHaveBeenCalledOnce();
    expect(promptBox()).toBeNull();
    expect(screen.queryByRole("log")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Continue with Google" }));
    expect(signIn).toHaveBeenCalledOnce();
    expect(await screen.findByText(/Finish signing in with your browser/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Open the browser again" })).toBeVisible();
  });

  it("signs in with ChatGPT instead, and can be called off", async () => {
    const waiting = Promise.withResolvers<never>();
    window.composer = mockComposerApi({
      account: {
        getStatus: async () => ({ isAvailable: true, email: null }),
        signIn: vi.fn().mockRejectedValue(new Error("offline")),
      },
      chatGpt: {
        signIn: () => waiting.promise,
        cancelSignIn: async () => waiting.reject(new Error("Signing in to ChatGPT was cancelled.")),
      },
    });
    renderPanel({ status: "not-set-up" });
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Continue with Google" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t reach its server");
    await user.click(screen.getByRole("button", { name: "Continue with ChatGPT" }));
    expect(screen.getByText(/Finish signing in with your browser/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Continue with Google" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(await screen.findByRole("button", { name: "Continue with Google" })).toBeVisible();
    expect(screen.getByRole("alert")).toHaveTextContent("cancelled");
  });

  it("leaves ChatGPT out of a build that doesn’t offer it", async () => {
    window.composer = mockComposerApi({
      account: { getStatus: async () => ({ isAvailable: true, email: null }) },
      chatGpt: { getStatus: async () => ({ isAvailable: false, email: null, previousEmail: null }) },
    });
    renderPanel({ status: "not-set-up" });
    expect(await screen.findByRole("button", { name: "Continue with Google" })).toBeVisible();
    expect(document.body).not.toHaveTextContent("ChatGPT");
  });

  it("says to sign in again after someone signs out of the plan they chose", () => {
    renderPanel({ status: "unconfigured", providerId: "chatgpt" });
    expect(screen.getByText(/signed out of ChatGPT/)).toBeVisible();
  });

  it("doesn’t offer Google in a build without a server", async () => {
    const { onOpenSettings } = renderPanel({ status: "not-set-up" });
    await userEvent.setup().click(await screen.findByRole("button", { name: "Add an API key" }));
    expect(onOpenSettings).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: "Continue with Google" })).toBeNull();
  });

  it("offers their credits to someone who is signed in but set to use their own keys", async () => {
    const setPayment = vi.fn().mockResolvedValue({ payment: "credits", credits: 50 });
    window.composer = mockComposerApi({
      account: { getStatus: async () => ({ isAvailable: true, email: "ana@example.com" }) },
      credits: { setPayment },
    });
    renderPanel({ status: "not-set-up" });
    await userEvent
      .setup()
      .click(await screen.findByRole("button", { name: "Use Composer credits" }));
    expect(setPayment).toHaveBeenCalledWith("credits");
  });

  it("says so when it can't switch to their credits", async () => {
    window.composer = mockComposerApi({
      account: {
        getStatus: vi.fn().mockResolvedValue({ isAvailable: true, email: "a@example.com" }),
      },
      credits: { setPayment: vi.fn().mockRejectedValue(new Error("disk full")) },
    });
    renderPanel({ status: "not-set-up" });
    await userEvent
      .setup()
      .click(await screen.findByRole("button", { name: "Use Composer credits" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("couldn’t switch to your credits");
  });

  it("keeps earlier messages in view", async () => {
    mockChat([{ id: "ask", role: "user", parts: [{ type: "text", text: "Add a bassline" }] }]);
    renderPanel({ status: "not-set-up" });
    expect(await screen.findByRole("button", { name: "Add an API key" })).toBeVisible();
    expect(screen.getByRole("log")).toHaveTextContent("Add a bassline");

    // Taken, a picture would be in a message box that nobody can see.
    const picture = new File(["x"], "a.png", { type: "image/png" });
    const dataTransfer = { files: [picture], items: [{ kind: "file", type: "image/png" }], types: ["Files"], getData: () => "" };
    expect(fireEvent.drop(screen.getByLabelText("Composer assistant"), { dataTransfer })).toBe(true);
  });

  it("keeps the Stop button while a reply is being written", () => {
    mockChat([], true);
    renderPanel({ status: "not-set-up" });
    expect(screen.getByRole("button", { name: "Stop generation" })).toBeEnabled();
  });
});
