// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { chatRate } from "@/lib/agent/chat-cost";
import { resetMusicProviderSelectionForTest } from "@/hooks/music-provider-selection";
import type { AgentStatus } from "../../../shared/agent-chat";
import {
  CHAT_MODELS,
  CHAT_PROVIDER_IDS,
  CREDIT_CHAT_PROVIDER_IDS,
  type ChatModelChoice,
  type ChatProviderId,
} from "@composer/assistant/chat-models";
import type { AiPayment } from "../../../shared/credits";
import type { ComposerDesktopApi } from "../../../shared/ipc";
import type { MusicProviderId } from "@composer/ai-music/music-provider";
import { ModelPicker } from "./ModelPicker";

interface Setup {
  keys: (ChatProviderId | "elevenlabs" | "acemusic" | "mureka")[];
  chat?: ChatModelChoice;
  music?: MusicProviderId;
  paymentDisabled?: boolean;
  chatError?: string;
  effort?: AgentStatus["effort"];
  payment?: AiPayment;
  newSongsOnlyIds?: MusicProviderId[];
}

async function openPicker({
  keys,
  chat = { providerId: "openai", modelId: "gpt-6.2-sol" },
  music = "lyria",
  paymentDisabled = false,
  chatError,
  effort = "medium",
  payment,
  newSongsOnlyIds,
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
          ...(["elevenlabs", "acemusic", "mureka", "codex"] as const).filter(
            (id) => keys.includes(id) || newSongsOnlyIds?.includes(id),
          ),
        ],
        newSongsOnlyIds,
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
    providers: (payment === "credits" ? CREDIT_CHAT_PROVIDER_IDS : CHAT_PROVIDER_IDS).map((id) => ({
      id,
      configured: keys.includes(id),
      models: CHAT_MODELS[id],
    })),
  };
  const onChatSelect = vi.fn();
  const onOpenSettings = vi.fn();
  render(
    <ModelPicker
      chat={status}
      paymentDisabled={paymentDisabled}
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

/** A model's row also has its price in its name. */
const option = (name: string) =>
  screen.getByRole("menuitemradio", { name: (found) => found === name || found.startsWith(`${name} `) });
const chatRows = (ids: readonly ChatProviderId[], payment: AiPayment) =>
  ids.flatMap((id) =>
    CHAT_MODELS[id].map(
      (model) => `${model.name} ${id === "codex" ? "In your plan" : chatRate(model.id, { inCredits: payment === "credits" })}`,
    ),
  );
const rows = () => screen.queryAllByRole("menuitemradio").map((item) => item.textContent.trim());

describe("ModelPicker", () => {
  beforeEach(resetMusicProviderSelectionForTest);

  it("names both models, and offers every one that has a key", async () => {
    const { button, onChatSelect, setMusicProvider } = await openPicker({
      keys: [...CHAT_PROVIDER_IDS, "elevenlabs", "acemusic", "mureka"],
    });
    expect(button).toHaveTextContent("GPT-6.2 Sol · Lyria 4");
    expect(rows()).toEqual([
      ...chatRows(CHAT_PROVIDER_IDS, "keys"),
      "ElevenLabs Music v2.5 $0.15 a minute",
      "Google Lyria 4 $0.10 a song",
      "ACE Music v1.1 Preview $0.15 a song",
      "Mureka V9.6 $0.15 a song",
      "ChatGPT Sound In your plan",
    ]);
    expect(screen.getByRole("menuitemradio", { name: /^GPT-6.2 Sol \$/ })).toBeChecked();
    expect(option("Google Lyria 4")).toBeChecked();
    expect(screen.queryByRole("menuitem", { name: /ChatGPT plan/ })).toBeNull();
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
    expect(rows()).toEqual(chatRows(["openai"], "keys"));

    const add = screen.getByRole("menuitem", {
      name: /Add Claude, Gemini, ElevenLabs, ACE Music, or Mureka key…/,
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

  it("lets the models, but not who pays, change during a reply", async () => {
    const { onChatSelect, setPayment } = await openPicker({
      keys: ["openai"],
      payment: "credits",
      paymentDisabled: true,
    });
    await userEvent.click(option("My own keys"));
    expect(setPayment).not.toHaveBeenCalled();
    expect(option("Google Lyria 4")).not.toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("menuitem", { name: /^Effort/ })).not.toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await userEvent.click(option("Gemini 4 Neon"));
    expect(onChatSelect).toHaveBeenCalledExactlyOnceWith({
      providerId: "gemini",
      modelId: "gemini-4-neon",
    });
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
    expect(rows()).toEqual([
      "Composer credits",
      "My own keys",
      ...chatRows(CREDIT_CHAT_PROVIDER_IDS, "credits"),
      "Google Lyria 4 10 credits a song",
    ]);
    expect(option("Composer credits")).toBeChecked();
    expect(screen.getByRole("menuitem", { name: /key…/ })).toHaveTextContent("Add ElevenLabs, ACE Music, or Mureka key…");

    await userEvent.click(option("My own keys"));
    expect(setPayment).toHaveBeenCalledExactlyOnceWith("keys");
  });

  it("says what a chat message costs, in what pays for it", async () => {
    await openPicker({ keys: [], payment: "credits" });
    expect(option("Claude Opus 5.6")).toHaveTextContent("11 credits");
    expect(option("GPT-6 Luna")).toHaveTextContent("Under 1 credit");
    expect(option("Claude Opus 5.6")).toHaveAccessibleDescription("Long chats and higher effort cost more");
  });

  it("says it in dollars to people with their own keys", async () => {
    await openPicker({ keys: ["anthropic"] });
    expect(option("Claude Opus 5.6")).toHaveTextContent("$0.11");
    expect(option("Claude Haiku 5.5")).toHaveTextContent("Under $0.01");
  });

  it("sets music that credits can't pay for apart, in dollars", async () => {
    const { setMusicProvider } = await openPicker({
      keys: ["acemusic", "mureka"],
      payment: "credits",
      newSongsOnlyIds: ["elevenlabs"],
    });
    expect(option("ElevenLabs Music v2.5")).toHaveTextContent("15 credits a minute");
    expect(option("Google Lyria 4")).toHaveTextContent("10 credits a song");
    const ownKey = within(screen.getByRole("group", { name: "Uses your own key" }));
    expect(ownKey.getAllByRole("menuitemradio").map((item) => item.textContent.trim())).toEqual([
      "ACE Music v1.1 Preview $0.15 a song",
      "Mureka V9.6 $0.15 a song",
    ]);
    await userEvent.click(option("Mureka V9.6"));
    expect(setMusicProvider).toHaveBeenCalledExactlyOnceWith("mureka");
  });

  it("has no such heading when the user's own keys pay for everything", async () => {
    await openPicker({ keys: ["gemini", "mureka"], payment: "keys" });
    expect(option("Mureka V9.6")).toBeInTheDocument();
    expect(screen.queryByText("Uses your own key")).toBeNull();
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
