// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { resetMusicProviderSelectionForTest } from "@/hooks/music-provider-selection";
import type { AgentStatus } from "../../../shared/agent-chat";
import {
  CHAT_MODELS,
  CHAT_PROVIDER_IDS,
  type ChatModelChoice,
  type ChatSourceId,
} from "@composer/assistant/chat-models";
import type { AiPayment } from "../../../shared/credits";
import type { ComposerDesktopApi } from "../../../shared/ipc";
import type { MusicProviderId } from "@composer/ai-music/music-provider";
import { ModelPicker } from "./ModelPicker";

interface Setup {
  keys: (ChatSourceId | "elevenlabs" | "acemusic")[];
  chat?: ChatModelChoice;
  music?: MusicProviderId;
  chatDisabled?: boolean;
  chatError?: string;
  effort?: AgentStatus["effort"];
  payment?: AiPayment;
}

async function openPicker({
  keys,
  chat = { providerId: "openai", modelId: "gpt-6.2-sol" },
  music = "lyria",
  chatDisabled = false,
  chatError,
  effort = "medium",
  payment,
}: Setup) {
  const setMusicProvider = vi.fn(async (activeProviderId: MusicProviderId) => ({
    activeProviderId,
  }));
  const setPayment = vi.fn(async (next: AiPayment) => ({ payment: next, credits: 800 }));
  window.composer = {
    settings: {
      getMusicProvider: async () => ({
        activeProviderId: music,
        configuredProviderIds: [
          ...(keys.includes("gemini") || payment === "credits" ? ["lyria"] : []),
          ...(["elevenlabs", "acemusic"] as const).filter((id) => keys.includes(id)),
        ],
      }),
      setMusicProvider,
    },
    credits: { setPayment },
  } as unknown as ComposerDesktopApi;

  const status: AgentStatus = {
    ...chat,
    effort,
    configured: payment === "credits" || keys.includes(chat.providerId),
    paysWithCredits: payment === "credits",
    providers: [
      {
        id: "chatgpt",
        configured: keys.includes("chatgpt"),
        models: [{ id: "gpt-6.2-sol", name: "GPT-6.2 Sol" }],
      },
      ...CHAT_PROVIDER_IDS.map((id) => ({
        id,
        configured: keys.includes(id),
        models: CHAT_MODELS[id],
      })),
    ],
  };
  const onChatSelect = vi.fn();
  const onOpenSettings = vi.fn();
  render(
    <ModelPicker
      chat={status}
      chatDisabled={chatDisabled}
      chatError={chatError ?? null}
      payment={payment}
      onChatSelect={onChatSelect}
      onOpenSettings={onOpenSettings}
    />,
  );
  const button = await screen.findByRole("button", { name: /^Models: / });
  await userEvent.click(button);
  return { button, onChatSelect, onOpenSettings, setMusicProvider, setPayment };
}

const option = (name: string) => screen.getByRole("menuitemradio", { name });
const options = () => screen.queryAllByRole("menuitemradio").map((item) => item.textContent);

describe("ModelPicker", () => {
  beforeEach(resetMusicProviderSelectionForTest);

  it("keeps the models of a ChatGPT plan apart from those that a key pays for", async () => {
    const { onChatSelect } = await openPicker({ keys: ["openai", "chatgpt"] });
    const plan = within(screen.getByRole("group", { name: "Chat with your ChatGPT plan" }));
    await userEvent.click(plan.getByRole("menuitemradio", { name: "GPT-6.2 Sol" }));
    expect(onChatSelect).toHaveBeenCalledWith({ providerId: "chatgpt", modelId: "gpt-6.2-sol" });
  });

  it("names both models, and offers every one that has a key", async () => {
    const { button, onChatSelect, setMusicProvider } = await openPicker({
      keys: [...CHAT_PROVIDER_IDS, "elevenlabs", "acemusic"],
    });
    expect(button).toHaveTextContent("GPT-6.2 Sol · Lyria 4");
    expect(options()).toEqual([
      ...CHAT_PROVIDER_IDS.flatMap((id) => CHAT_MODELS[id].map(({ name }) => name)),
      "ElevenLabs Music v2.5",
      "Google Lyria 4",
      "ACE Music v1.1 Preview",
    ]);
    expect(option("GPT-6.2 Sol")).toBeChecked();
    expect(option("Google Lyria 4")).toBeChecked();
    expect(screen.queryByRole("menuitem", { name: /key…/ })).toBeNull();

    await userEvent.click(option("Claude Sonnet 5.6"));
    expect(onChatSelect).toHaveBeenCalledExactlyOnceWith({
      providerId: "anthropic",
      modelId: "claude-sonnet-5-6",
    });

    await userEvent.click(button);
    await userEvent.click(option("ElevenLabs Music v2.5"));
    expect(setMusicProvider).toHaveBeenCalledExactlyOnceWith("elevenlabs");
    expect(button).toHaveTextContent("GPT-6.2 Sol · ElevenLabs v2.5");
  });

  it("leads to Settings for the missing keys, and says what needs Gemini", async () => {
    const { button, onOpenSettings } = await openPicker({ keys: ["openai"] });
    expect(button).toHaveTextContent("GPT-6.2 Sol · No music");
    expect(options()).toEqual(CHAT_MODELS.openai.map(({ name }) => name));

    const add = screen.getByRole("menuitem", {
      name: /Add Claude, Gemini, ElevenLabs, or ACE Music key…/,
    });
    expect(add).toHaveTextContent("Lyria and listening to your audio need Gemini.");
    await userEvent.click(add);
    expect(onOpenSettings).toHaveBeenCalledOnce();
  });

  it("lets the user move on when the picked chat model lost its key", async () => {
    const { button } = await openPicker({
      keys: ["gemini"],
      chat: { providerId: "anthropic", modelId: "claude-opus-5-6" },
    });
    expect(button).toHaveTextContent("No chat model · Lyria 4");
    expect(option("Gemini 4 Neon")).not.toBeChecked();
  });

  it("keeps the chat model, but not the music one, fixed during a reply", async () => {
    await openPicker({ keys: ["openai", "gemini", "elevenlabs"], chatDisabled: true });
    expect(option("GPT-6 Luna")).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("menuitem", { name: /^Effort/ })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    expect(option("ElevenLabs Music v2.5")).not.toHaveAttribute("aria-disabled", "true");
  });

  it("sets how hard the chat model thinks", async () => {
    const { onChatSelect } = await openPicker({ keys: ["openai"] });
    const effort = screen.getByRole("menuitem", { name: /^Effort/ });
    expect(effort).toHaveTextContent("Medium");
    await userEvent.click(effort);
    expect(await screen.findByRole("menuitemradio", { name: "Medium" })).toBeChecked();
    await userEvent.click(option("Extra high"));
    expect(onChatSelect).toHaveBeenCalledExactlyOnceWith({
      providerId: "openai",
      modelId: "gpt-6.2-sol",
      effort: "xhigh",
    });
  });

  it("has no effort for a model that may not take one", async () => {
    await openPicker({ keys: ["openai"], effort: null });
    expect(screen.queryByRole("menuitem", { name: /^Effort/ })).toBeNull();
  });

  it("offers every chat model and Lyria without a key while credits pay", async () => {
    const { setPayment } = await openPicker({ keys: [], payment: "credits" });
    expect(options()).toEqual([
      "Composer credits",
      "My own keys",
      ...CHAT_PROVIDER_IDS.flatMap((id) => CHAT_MODELS[id].map(({ name }) => name)),
      "Google Lyria 4",
    ]);
    expect(option("Composer credits")).toBeChecked();
    expect(screen.getByRole("menuitem", { name: /key…/ })).toHaveTextContent("Add ElevenLabs or ACE Music key…");

    await userEvent.click(option("My own keys"));
    expect(setPayment).toHaveBeenCalledExactlyOnceWith("keys");
  });

  it("does not mention credits to people who are not signed in", async () => {
    await openPicker({ keys: ["openai"] });
    expect(screen.queryByText("Pay with")).toBeNull();
  });

  it("shows when a model could not be changed", async () => {
    await openPicker({ keys: ["openai"], chatError: "Could not change the chat model." });
    expect(screen.getByRole("alert")).toHaveTextContent("Could not change the chat model.");
  });
});
