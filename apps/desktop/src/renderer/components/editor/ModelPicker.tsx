"use client";

import type { ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";

import {
  Menu,
  MenuContent,
  MenuGroupLabel,
  MenuItem,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
  MenuTrigger,
} from "@composer/ui/components/menu";
import { isMusicProviderId } from "@/hooks/music-provider-selection";
import { useMusicProviderSelection } from "@/hooks/useMusicProviderSelection";
import { setAiPayment } from "@/hooks/credits";
import type { AgentStatus } from "../../../shared/agent-chat";
import { aiPaymentSchema, type AiPayment } from "../../../shared/credits";
import {
  CHAT_EFFORT_NAMES,
  CHAT_EFFORTS,
  CHAT_PROVIDER_NAMES,
  CHATGPT_PLAN,
  type ChatEffort,
  type ChatModelChoice,
} from "@composer/assistant/chat-models";
import {
  MUSIC_MODELS,
  MUSIC_PROVIDER_IDS,
  MUSIC_PROVIDER_NAMES,
} from "@composer/ai-music/music-provider";

const optionValue = ({ providerId, modelId }: ChatModelChoice) =>
  `${providerId}/${modelId}`;

const PAYMENT_OPTIONS: ModelOption[] = [
  { value: "credits", name: "Composer credits" },
  { value: "keys", name: "My own keys" },
];

const keyNames = new Intl.ListFormat("en", { type: "disjunction" });

interface ModelPickerProps {
  /** Null until it has loaded. */
  chat: AgentStatus | null;
  chatDisabled: boolean;
  chatError: string | null;
  onChatSelect: (choice: ChatModelChoice) => void;
  /** Missing when nobody is signed in to Composer, so only their own keys can pay. */
  payment?: AiPayment;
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
  /** More rows of the section, below its models. */
  children?: ReactNode;
}

function ModelSection({
  title,
  options,
  value,
  disabled,
  onSelect,
  children,
}: ModelSectionProps) {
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
      {children}
      <MenuSeparator className="last:hidden" />
    </>
  );
}

function EffortMenu({
  value,
  disabled,
  onSelect,
}: {
  value: ChatEffort;
  disabled: boolean;
  onSelect: (effort: ChatEffort) => void;
}) {
  return (
    <MenuSub>
      <MenuSubTrigger disabled={disabled}>
        <span className="font-medium">Effort</span>
        <span className="ml-auto text-muted-foreground">{CHAT_EFFORT_NAMES[value]}</span>
        <ChevronRight className="size-3.5 opacity-60" aria-hidden />
      </MenuSubTrigger>
      <MenuSubContent className="min-w-36" aria-label="Effort">
        <MenuRadioGroup
          name="Effort"
          value={value}
          onValueChange={(next) => {
            const effort = CHAT_EFFORTS.find((id) => id === next);
            if (effort) onSelect(effort);
          }}
        >
          {CHAT_EFFORTS.map((effort) => (
            <MenuRadioItem
              key={effort}
              value={effort}
              label={CHAT_EFFORT_NAMES[effort]}
              closeOnSelect
              compact
            >
              {CHAT_EFFORT_NAMES[effort]}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuSubContent>
    </MenuSub>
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

function chatChoices({ providers, paysWithCredits }: AgentStatus) {
  return providers
    .filter(({ id, configured }) => configured || (paysWithCredits && id !== CHATGPT_PLAN))
    .flatMap(({ id, models }) =>
      models.map(({ id: modelId, name }) => {
        const choice = { providerId: id, modelId };
        return { choice, name, value: optionValue(choice) };
      }),
    );
}

/** The chat models, with those that a ChatGPT plan pays for apart from the rest. */
function ChatSections({
  chat,
  options,
  value,
  disabled,
  onSelect,
}: {
  chat: AgentStatus;
  options: ReturnType<typeof chatChoices>;
  value: string;
  disabled: boolean;
  onSelect: (choice: ChatModelChoice) => void;
}) {
  const active = options.find((option) => option.value === value)?.choice;
  const { effort } = chat;
  return [true, false].map((isPlan) => (
    <ModelSection
      key={String(isPlan)}
      title={isPlan ? "Chat with your ChatGPT plan" : "Chat"}
      options={options.filter(({ choice }) => (choice.providerId === CHATGPT_PLAN) === isPlan)}
      value={value}
      disabled={disabled}
      onSelect={(next) => {
        const option = options.find((candidate) => candidate.value === next);
        if (option) onSelect(option.choice);
      }}
    >
      {active && effort && (active.providerId === CHATGPT_PLAN) === isPlan && (
        <EffortMenu
          value={effort}
          disabled={disabled}
          onSelect={(next) => onSelect({ ...active, effort: next })}
        />
      )}
    </ModelSection>
  ));
}

/** One menu for the models that chat and make music. It offers those with a key, and the way to add the others. */
export function ModelPicker({
  chat,
  chatDisabled,
  chatError,
  onChatSelect,
  payment,
  onOpenSettings,
}: ModelPickerProps) {
  const music = useMusicProviderSelection();
  if (!chat || !music.hasLoaded) return null;

  const chatOptions = chatChoices(chat);
  const chatValue = `${chat.providerId}/${chat.modelId}`;
  const musicWithKey = new Set(music.configuredProviderIds);
  const musicOptions = MUSIC_PROVIDER_IDS.filter((id) => musicWithKey.has(id)).map((id) => ({
    value: id,
    ...MUSIC_MODELS[id],
  }));

  // Lyria uses the Gemini key, which chat already lists.
  const missingKeys = chat.providers.flatMap(({ id, configured }) =>
    id === CHATGPT_PLAN || configured || chat.paysWithCredits ? [] : [CHAT_PROVIDER_NAMES[id]],
  );
  for (const id of ["elevenlabs", "acemusic"] as const) {
    if (!musicWithKey.has(id)) missingKeys.push(MUSIC_PROVIDER_NAMES[id]);
  }

  const chatName = nameOf(chatOptions, chatValue) ?? "No chat model";
  const musicName =
    musicOptions.find(({ value }) => value === music.activeProviderId)?.shortName ?? "No music";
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
          {payment && (
            <ModelSection
              title="Pay with"
              options={PAYMENT_OPTIONS}
              value={payment}
              disabled={chatDisabled}
              onSelect={(next) => void setAiPayment(aiPaymentSchema.parse(next))}
            />
          )}
          <ChatSections
            chat={chat}
            options={chatOptions}
            value={chatValue}
            disabled={chatDisabled}
            onSelect={onChatSelect}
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
