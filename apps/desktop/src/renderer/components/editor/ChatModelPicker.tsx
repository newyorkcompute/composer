"use client";

import { SelectField } from "@/components/ui/select-field";
import type { AgentStatus } from "../../../shared/agent-chat";
import {
  CHAT_PROVIDER_NAMES,
  type ChatModelChoice,
} from "../../../shared/chat-provider";

const ADD_KEY = "add-key";

const optionValue = ({ providerId, modelId }: ChatModelChoice) =>
  `${providerId}/${modelId}`;

interface ChatModelPickerProps {
  status: AgentStatus;
  disabled: boolean;
  error: string | null;
  onSelect: (choice: ChatModelChoice) => void;
  onOpenSettings?: () => void;
}

/** Offers the models of every provider that has a key, and the way to add the others. */
export function ChatModelPicker({
  status: { providerId, modelId, configured, providers },
  disabled,
  error,
  onSelect,
  onOpenSettings,
}: ChatModelPickerProps) {
  const available = providers.filter((provider) => provider.configured);
  // The banner above already asks for a first key.
  if (available.length === 0) return null;

  const missing = providers.filter((provider) => !provider.configured);
  const choices = available.flatMap(({ id, models }) =>
    models.map((model) => ({ providerId: id, modelId: model.id })),
  );
  const cannotListen = missing.some(({ id }) => id === "gemini");

  return (
    <div className="editor-composer-provider">
      <div className="editor-composer-provider-row">
        <span className="editor-composer-provider-label">Chat</span>
        <SelectField
          size="sm"
          value={
            configured && providerId && modelId
              ? optionValue({ providerId, modelId })
              : null
          }
          placeholder="Pick a model"
          disabled={disabled}
          aria-label="Chat model"
          onValueChange={(value) => {
            if (value === ADD_KEY) {
              onOpenSettings?.();
              return;
            }
            const choice = choices.find((entry) => optionValue(entry) === value);
            if (choice) onSelect(choice);
          }}
        >
          {available.map(({ id, models }) => (
            <optgroup key={id} label={CHAT_PROVIDER_NAMES[id]}>
              {models.map((model) => (
                <option
                  key={model.id}
                  value={optionValue({ providerId: id, modelId: model.id })}
                >
                  {model.name}
                </option>
              ))}
            </optgroup>
          ))}
          {missing.length > 0 && onOpenSettings ? (
            <option value={ADD_KEY}>
              {`Add ${missing.map(({ id }) => CHAT_PROVIDER_NAMES[id]).join(" or ")} key…`}
            </option>
          ) : null}
        </SelectField>
      </div>
      {cannotListen ? (
        <p className="editor-composer-provider-hint">
          Listening to your audio also needs a Gemini key.
        </p>
      ) : null}
      {error ? (
        <p className="editor-composer-provider-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
