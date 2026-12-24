// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { AgentStatus } from "../../../shared/agent-chat";
import {
  CHAT_MODELS,
  CHAT_PROVIDER_IDS,
  type ChatModelChoice,
  type ChatProviderId,
} from "../../../shared/chat-provider";
import { ChatModelPicker } from "./ChatModelPicker";

function renderPicker(
  withKey: ChatProviderId[],
  { providerId, modelId }: ChatModelChoice = {
    providerId: "openai",
    modelId: "gpt-6.2-sol",
  },
) {
  const status: AgentStatus = {
    providerId,
    modelId,
    configured: withKey.includes(providerId),
    providers: CHAT_PROVIDER_IDS.map((id) => ({
      id,
      configured: withKey.includes(id),
      models: CHAT_MODELS[id],
    })),
  };
  const onSelect = vi.fn();
  const onOpenSettings = vi.fn();
  render(
    <ChatModelPicker
      status={status}
      disabled={false}
      error={null}
      onSelect={onSelect}
      onOpenSettings={onOpenSettings}
    />,
  );
  return { onSelect, onOpenSettings };
}

const picker = () => screen.getByRole("combobox", { name: "Chat model" });
const options = () => screen.getAllByRole("option").map((option) => option.textContent);

describe("ChatModelPicker", () => {
  it("offers only models whose provider has a key, and a way to add the others", async () => {
    const { onSelect, onOpenSettings } = renderPicker(["openai", "anthropic"]);
    expect(picker()).toHaveTextContent("GPT-6.2 Sol");

    await userEvent.click(picker());
    expect(options()).toEqual([
      "GPT-6.2 Sol",
      "GPT-6.3 Astra",
      "GPT-6 Luna",
      "Claude Opus 5.6",
      "Claude Sonnet 5.6",
      "Claude Haiku 5.5",
      "Add Gemini key…",
    ]);

    await userEvent.click(screen.getByRole("option", { name: "Claude Sonnet 5.6" }));
    expect(onSelect).toHaveBeenCalledExactlyOnceWith({
      providerId: "anthropic",
      modelId: "claude-sonnet-5-6",
    });

    await userEvent.click(picker());
    await userEvent.click(screen.getByRole("option", { name: "Add Gemini key…" }));
    expect(onOpenSettings).toHaveBeenCalledOnce();
    expect(onSelect).toHaveBeenCalledOnce();
  });

  it("says that listening needs a Gemini key only while there is none", () => {
    renderPicker(["openai"]);
    expect(screen.getByText(/Listening to your audio/)).toBeInTheDocument();
  });

  it("offers everything and adds nothing once every provider has a key", async () => {
    renderPicker([...CHAT_PROVIDER_IDS]);
    expect(screen.queryByText(/Listening to your audio/)).not.toBeInTheDocument();
    await userEvent.click(picker());
    expect(options()).toHaveLength(8);
  });

  it("lets the user move on when the picked model lost its key", () => {
    renderPicker(["openai"], { providerId: "anthropic", modelId: "claude-opus-5-6" });
    expect(picker()).toHaveTextContent("Pick a model");
  });

  it("stays out of the way until there is a first key", () => {
    renderPicker([]);
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  });
});
