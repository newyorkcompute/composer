"use client";

import { useId, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";

import {
  Menu,
  MenuContent,
  MenuGroupLabel,
  MenuItem,
  MenuItemIcon,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
  MenuTrigger,
} from "@composer/ui/components/menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@composer/ui/components/tooltip";
import googleLogo from "@composer/ui/company-logos/google.svg";
import { CompanyLogo, type LogoCompany } from "@composer/ui/components/company-logo";
import { cn } from "@composer/ui/lib/utils";
import { isMusicProviderId } from "@/hooks/music-provider-selection";
import { useMusicProviderSelection } from "@/hooks/useMusicProviderSelection";
import { chatRate } from "@/lib/agent/chat-cost";
import { addPartsHint } from "@/lib/agent/service-reason";
import { isMusicOnCredits } from "@/lib/music/music-prices";
import { setAiPayment } from "@/hooks/credits";
import type { AgentStatus } from "../../../shared/agent-chat";
import { aiPaymentSchema, type AiPayment } from "../../../shared/credits";
import {
  CHAT_EFFORT_NAMES,
  CHAT_EFFORTS,
  CHAT_PROVIDER_NAMES,
  type ChatEffort,
  type ChatModelChoice,
  type ChatProviderId,
} from "@composer/assistant/chat-models";
import {
  MUSIC_MODELS,
  MUSIC_PROVIDER_IDS,
  MUSIC_PROVIDER_NAMES,
  musicRate,
  type MusicProviderId,
} from "@composer/ai-music/music-provider";

const optionValue = ({ providerId, modelId }: ChatModelChoice) =>
  `${providerId}/${modelId}`;

const PAYMENT_OPTIONS: ModelOption[] = [
  { value: "credits", name: "Composer credits" },
  { value: "keys", name: "My own keys" },
];

type ModelProvider = ChatProviderId | MusicProviderId;

const PROVIDER_NAMES = { ...CHAT_PROVIDER_NAMES, ...MUSIC_PROVIDER_NAMES };

/** The company behind each model. */
const MODEL_COMPANIES: Record<ModelProvider, LogoCompany> = {
  openai: "openai",
  anthropic: "anthropic",
  gemini: "google",
  lyria: "google",
  elevenlabs: "elevenlabs",
  acemusic: "acemusic",
  mureka: "mureka",
  codex: "openai",
};

/** Empty in a row without a company, so that the names line up. */
function LogoSlot({ provider }: { provider?: ModelProvider }) {
  const company = provider && MODEL_COMPANIES[provider];
  return (
    <MenuItemIcon className="size-3.5">
      {company && <CompanyLogo company={company} googleLogo={googleLogo} className="size-3.5" />}
    </MenuItemIcon>
  );
}

/** The closed button. Where a chat model's name would be cut off, it shows the companies' logos instead. */
function PickerButton({
  label,
  providers,
  tooltipContainer,
}: {
  label: string;
  providers: ModelProvider[];
  /** Has to be the picker, whose width decides whether the tooltip is needed. */
  tooltipContainer: Element | null;
}) {
  const companies = [...new Set(providers.map((id) => MODEL_COMPANIES[id]))];
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <MenuTrigger
            variant="quiet"
            size="xs"
            className="max-w-full"
            aria-label={`Models: ${label}`}
          />
        }
      >
        <span className={cn("truncate", companies.length > 0 && "@max-[9rem]/model-picker:hidden")}>
          {label}
        </span>
        <span className="hidden shrink-0 items-center gap-1.5 @max-[9rem]/model-picker:flex @max-[4.5rem]/model-picker:gap-1">
          {companies.map((company) => (
            <CompanyLogo
              key={company}
              company={company}
              googleLogo={googleLogo}
              className="size-3.5"
            />
          ))}
        </span>
        <ChevronDown className="opacity-60 @max-[4.5rem]/model-picker:hidden" aria-hidden />
      </TooltipTrigger>
      <TooltipContent
        side="top"
        container={tooltipContainer}
        className="hidden @max-[9rem]/model-picker:inline-flex"
      >
        {label}
      </TooltipContent>
    </Tooltip>
  );
}

const keyNames = new Intl.ListFormat("en", { type: "disjunction" });

interface ModelPickerProps {
  /** Null until it has loaded. */
  chat: AgentStatus | null;
  /** While the chat works. Its next step uses the new model, but who pays stays. */
  paymentDisabled: boolean;
  chatError: string | null;
  onChatSelect: (choice: ChatModelChoice) => void;
  /** Missing when nobody is signed in to Composer, so only their own keys can pay. */
  payment?: AiPayment;
  onOpenSettings?: () => void;
}

interface ModelOption {
  value: string;
  name: string;
  provider?: ModelProvider;
  /** What it costs, on the right of its row. */
  price?: string | null;
  /** More about it, while the row is pointed at or has focus. */
  hint?: string | false | null;
}

function ModelRow({
  option,
  disabled,
  hintContainer,
}: {
  option: ModelOption;
} & Pick<ModelGroupProps, "disabled" | "hintContainer">) {
  const row = (
    <MenuRadioItem
      value={option.value}
      label={option.name}
      detail={option.price}
      disabled={disabled}
      closeOnSelect
      compact
    >
      <LogoSlot provider={option.provider} />
      {option.name}
    </MenuRadioItem>
  );
  if (!option.hint) return row;
  return (
    <Tooltip>
      <TooltipTrigger render={row} />
      <TooltipContent side="right" container={hintContainer}>
        {option.hint}
      </TooltipContent>
    </Tooltip>
  );
}

interface ModelGroupProps {
  title: string;
  /** Names the prices, where they need it. */
  priceTitle?: string;
  /** Where the hints go, since a menu may only hold its items. */
  hintContainer?: Element | null;
  options: ModelOption[];
  value: string;
  disabled?: boolean;
  onSelect: (value: string) => void;
}

function ModelGroup({
  title,
  priceTitle,
  hintContainer,
  options,
  value,
  disabled,
  onSelect,
}: ModelGroupProps) {
  if (options.length === 0) return null;
  return (
    <MenuRadioGroup name={title} value={value} onValueChange={onSelect}>
      <MenuGroupLabel variant="caption">
        {title}
        {priceTitle && <span className="mr-5.5 ml-auto font-normal">{priceTitle}</span>}
      </MenuGroupLabel>
      {options.map((option) => (
        <ModelRow
          key={option.value}
          option={option}
          disabled={disabled}
          hintContainer={hintContainer}
        />
      ))}
    </MenuRadioGroup>
  );
}

function ModelSection({
  children,
  ...group
}: ModelGroupProps & {
  /** More rows of the section, below its models. */
  children?: ReactNode;
}) {
  if (group.options.length === 0) return null;
  return (
    <>
      <ModelGroup {...group} />
      {children}
      <MenuSeparator className="last:hidden" />
    </>
  );
}

function EffortMenu({
  value,
  onSelect,
}: {
  value: ChatEffort;
  onSelect: (effort: ChatEffort) => void;
}) {
  const costId = useId();
  return (
    <MenuSub>
      <MenuSubTrigger>
        <LogoSlot />
        <span className="font-medium">Effort</span>
        <span className="ml-auto text-muted-foreground">{CHAT_EFFORT_NAMES[value]}</span>
        <ChevronRight className="size-3.5 opacity-60" aria-hidden />
      </MenuSubTrigger>
      <MenuSubContent className="min-w-36" aria-label="Effort" aria-describedby={costId}>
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
        <MenuSeparator />
        <p id={costId} className="px-2.5 py-1 text-caption text-muted-foreground">
          Higher effort costs more.
        </p>
      </MenuSubContent>
    </MenuSub>
  );
}

/** The ways to get more models: a key, or the person's own ChatGPT plan. */
function AddModelItems({
  missingKeys,
  hasCodex,
  onSelect,
}: {
  missingKeys: ModelProvider[];
  /** It can listen too. */
  hasCodex: boolean;
  onSelect: () => void;
}) {
  return (
    <>
      {missingKeys.length > 0 && (
        <MenuItem compact className="items-start" onSelect={onSelect}>
          <span className="flex h-lh items-center">
            <LogoSlot provider={missingKeys.length === 1 ? missingKeys[0] : undefined} />
          </span>
          <span className="flex flex-col gap-0.5">
            <span>{`Add ${keyNames.format(missingKeys.map((id) => PROVIDER_NAMES[id]))} key…`}</span>
            {missingKeys.includes("gemini") && (
              <span className="text-xs font-normal text-muted-foreground">
                {hasCodex ? "Lyria needs Gemini." : "Lyria and listening to your audio need Gemini."}
              </span>
            )}
          </span>
        </MenuItem>
      )}
      {!hasCodex && (
        <MenuItem compact onSelect={onSelect}>
          <LogoSlot provider="codex" />
          Use your ChatGPT plan…
        </MenuItem>
      )}
    </>
  );
}

function chatChoices({ providers, paysWithCredits }: AgentStatus) {
  return providers
    .filter((provider) => provider.configured || paysWithCredits)
    .flatMap(({ id, models }) =>
      models.map(({ id: modelId, name }) => {
        const choice = { providerId: id, modelId };
        const isInPlan = id === "codex";
        const price = isInPlan ? "In your plan" : chatRate(modelId, { inCredits: paysWithCredits });
        return {
          choice,
          name,
          value: optionValue(choice),
          provider: id,
          price,
          hint: price && !isInPlan && "Long chats and higher effort cost more",
        };
      }),
    );
}

/** One menu for the models that chat and make music. It offers those with a key, and the way to add the others. */
export function ModelPicker({
  chat,
  paymentDisabled,
  chatError,
  onChatSelect,
  payment,
  onOpenSettings,
}: ModelPickerProps) {
  const music = useMusicProviderSelection();
  const [picker, setPicker] = useState<HTMLDivElement | null>(null);
  if (!chat || !music.hasLoaded) return null;

  const chatOptions = chatChoices(chat);
  const chatValue = `${chat.providerId}/${chat.modelId}`;
  const chatOption = chatOptions.find(({ value }) => value === chatValue);
  const chatChoice = chatOption?.choice;
  const musicWithKey = new Set(music.configuredProviderIds);
  const musicOptions = MUSIC_PROVIDER_IDS.filter((id) => musicWithKey.has(id)).map((id) => {
    const inCredits = isMusicOnCredits(id, payment, music.newSongsOnlyIds);
    return {
      value: id,
      provider: id,
      price: musicRate(id, { inCredits }),
      hint: addPartsHint({ ...music, activeProviderId: id }),
      needsOwnKey: payment === "credits" && !inCredits,
      ...MUSIC_MODELS[id],
    };
  });

  const musicGroup = {
    hintContainer: picker,
    value: music.activeProviderId,
    disabled: music.isBusy,
    onSelect: (next: string) => {
      if (isMusicProviderId(next)) void music.selectProvider(next);
    },
  };

  // Lyria uses the Gemini key, which chat already lists.
  const missingKeys: ModelProvider[] = chat.providers
    .filter((provider) => !provider.configured && !chat.paysWithCredits && provider.id !== "codex")
    .map(({ id }) => id);
  for (const id of ["elevenlabs", "acemusic", "mureka"] as const) {
    if (!musicWithKey.has(id)) missingKeys.push(id);
  }

  const musicOption = musicOptions.find(({ value }) => value === music.activeProviderId);
  const label = `${chatOption?.name ?? "No chat model"} · ${musicOption?.shortName ?? "No music"}`;
  const inUse = [chatOption, musicOption].flatMap((option) => option?.provider ?? []);
  const error = chatError ?? music.error;

  return (
    <div ref={setPicker} className="editor-model-picker @container/model-picker">
      <Menu>
        <PickerButton label={label} providers={inUse} tooltipContainer={picker} />
        <MenuContent
          side="top"
          align="start"
          className="w-80"
          aria-label="Models"
        >
          {payment && (
            <ModelSection
              title="Pay with"
              options={PAYMENT_OPTIONS}
              value={payment}
              disabled={paymentDisabled}
              onSelect={(next) => void setAiPayment(aiPaymentSchema.parse(next))}
            />
          )}
          <ModelSection
            title="Chat"
            priceTitle="Usual cost per message"
            hintContainer={picker}
            options={chatOptions}
            value={chatValue}
            onSelect={(next) => {
              const option = chatOptions.find(({ value }) => value === next);
              if (option) onChatSelect(option.choice);
            }}
          >
            {chatChoice && chat.effort && (
              <EffortMenu
                value={chat.effort}
                onSelect={(effort) => onChatSelect({ ...chatChoice, effort })}
              />
            )}
          </ModelSection>
          <ModelSection
            {...musicGroup}
            title="Music"
            options={musicOptions.filter(({ needsOwnKey }) => !needsOwnKey)}
          >
            <ModelGroup
              {...musicGroup}
              title="Uses your own key"
              options={musicOptions.filter(({ needsOwnKey }) => needsOwnKey)}
            />
          </ModelSection>
          {onOpenSettings && (
            <AddModelItems missingKeys={missingKeys} hasCodex={musicWithKey.has("codex")} onSelect={onOpenSettings} />
          )}
        </MenuContent>
      </Menu>
      {error && (
        <p className="text-caption text-danger" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
