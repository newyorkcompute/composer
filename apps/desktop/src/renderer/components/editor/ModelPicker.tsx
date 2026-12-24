"use client";

import { ChevronDown } from "lucide-react";

import {
  Menu,
  MenuContent,
  MenuGroupLabel,
  MenuItem,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from "@/components/ui/menu";
import { isMusicProviderId } from "@/hooks/music-provider-selection";
import { useMusicProviderSelection } from "@/hooks/useMusicProviderSelection";
import type { AgentStatus } from "../../../shared/agent-chat";
import {
  CHAT_PROVIDER_NAMES,
  type ChatModelChoice,
} from "../../../shared/chat-provider";

const optionValue = ({ providerId, modelId }: ChatModelChoice) =>
  `${providerId}/${modelId}`;

const keyNames = new Intl.ListFormat("en", { type: "disjunction" });

interface ModelPickerProps {
  /** Null until it has loaded. */
  chat: AgentStatus | null;
  chatDisabled: boolean;
  chatError: string | null;
  onChatSelect: (choice: ChatModelChoice) => void;
  onOpenSettings?: () => void;
}

interface ModelOption {
  value: string;
  name: string;
}

interface ModelSectionProps {
  title: string;
  options: ModelOption[];
  value: string;
  disabled: boolean;
  onSelect: (value: string) => void;
}

function ModelSection({ title, options, value, disabled, onSelect }: ModelSectionProps) {
  if (options.length === 0) return null;
  return (
    <>
      <MenuRadioGroup name={title} value={value} onValueChange={onSelect}>
        <MenuGroupLabel variant="caption">{title}</MenuGroupLabel>
        {options.map((option) => (
          <MenuRadioItem
            key={option.value}
            value={option.value}
            label={option.name}
            disabled={disabled}
            closeOnSelect
            compact
          >
            {option.name}
          </MenuRadioItem>
        ))}
      </MenuRadioGroup>
      <MenuSeparator className="last:hidden" />
    </>
  );
}

function AddKeyItem({
  missingKeys,
  onSelect,
}: {
  missingKeys: string[];
  onSelect: () => void;
}) {
  return (
    <MenuItem stack compact onSelect={onSelect}>
      <span>{`Add ${keyNames.format(missingKeys)} key…`}</span>
      {missingKeys.includes(CHAT_PROVIDER_NAMES.gemini) && (
        <span className="text-xs font-normal text-muted-foreground">
          Lyria and listening to your audio need Gemini.
        </span>
      )}
    </MenuItem>
  );
}

const nameOf = (options: ModelOption[], value: string) =>
  options.find((option) => option.value === value)?.name;

function chatChoices({ providers }: AgentStatus) {
  return providers
    .filter((provider) => provider.configured)
    .flatMap(({ id, models }) =>
      models.map(({ id: modelId, name }) => {
        const choice = { providerId: id, modelId };
        return { choice, name, value: optionValue(choice) };
      }),
    );
}

/** One menu for the models that chat and make music. It offers those with a key, and the way to add the others. */
export function ModelPicker({
  chat,
  chatDisabled,
  chatError,
  onChatSelect,
  onOpenSettings,
}: ModelPickerProps) {
  const music = useMusicProviderSelection();
  if (!chat || !music.hasLoaded) return null;

  const chatOptions = chatChoices(chat);
  const chatValue = `${chat.providerId}/${chat.modelId}`;
  const musicOptions = [
    { value: "elevenlabs", name: "ElevenLabs", configured: music.elevenLabsConfigured },
    { value: "lyria", name: "Lyria", configured: music.lyriaConfigured },
  ].filter((provider) => provider.configured);

  // Lyria uses the Gemini key, which chat already lists.
  const missingKeys = chat.providers
    .filter((provider) => !provider.configured)
    .map(({ id }) => CHAT_PROVIDER_NAMES[id]);
  if (!music.elevenLabsConfigured) missingKeys.push("ElevenLabs");

  const chatName = nameOf(chatOptions, chatValue) ?? "No chat model";
  const musicName = nameOf(musicOptions, music.activeProviderId) ?? "No music";
  const label = `${chatName} · ${musicName}`;
  const error = chatError ?? music.error;

  return (
    <div className="editor-model-picker">
      <Menu>
        <MenuTrigger
          variant="quiet"
          size="xs"
          className="max-w-full"
          aria-label={`Models: ${label}`}
        >
          <span className="truncate">{label}</span>
          <ChevronDown className="opacity-60" aria-hidden />
        </MenuTrigger>
        <MenuContent
          side="top"
          align="start"
          className="max-h-(--available-height) w-60 overflow-y-auto overscroll-contain"
          aria-label="Models"
        >
          <ModelSection
            title="Chat"
            options={chatOptions}
            value={chatValue}
            disabled={chatDisabled}
            onSelect={(next) => {
              const option = chatOptions.find(({ value }) => value === next);
              if (option) onChatSelect(option.choice);
            }}
          />
          <ModelSection
            title="Music"
            options={musicOptions}
            value={music.activeProviderId}
            disabled={music.isBusy}
            onSelect={(next) => {
              if (isMusicProviderId(next)) void music.selectProvider(next);
            }}
          />
          {missingKeys.length > 0 && onOpenSettings && (
            <AddKeyItem missingKeys={missingKeys} onSelect={onOpenSettings} />
          )}
        </MenuContent>
      </Menu>
      {error && (
        <p className="text-caption text-destructive" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
