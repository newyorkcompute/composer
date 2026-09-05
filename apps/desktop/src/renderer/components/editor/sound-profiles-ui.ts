import { FINETUNE_STATUS_LABELS } from "../../../shared/music-finetune-constants";
import type { MusicFinetune } from "../../../shared/music-finetune-schema";

export type SoundProfilesLoadState = "idle" | "loading" | "loading-more";
export type SoundProfileStatusLabels = typeof FINETUNE_STATUS_LABELS;
export type SoundProfileStrengthSaveState = "idle" | "saving" | "error";

export type CreateFormState = {
  name: string;
  genre: string;
  tags: string;
  visibility: "private" | "workspace";
  confirmOwnership: boolean;
  confirmTrainingCost: boolean;
  isCreating: boolean;
};

export type EditFormState = {
  id: string | null;
  name: string;
  genre: string;
  tags: string;
  visibility: "private" | "workspace";
};

export type UiState = {
  create: CreateFormState;
  edit: EditFormState;
  busyProfileId: string | null;
  feedback: string | null;
};

export type UiAction =
  | { type: "set-create-field"; field: keyof CreateFormState; value: string | boolean }
  | { type: "reset-create-form" }
  | { type: "set-creating"; value: boolean }
  | { type: "begin-edit"; profile: MusicFinetune }
  | { type: "cancel-edit" }
  | { type: "set-edit-field"; field: Exclude<keyof EditFormState, "id">; value: string }
  | { type: "set-busy-profile"; profileId: string | null }
  | { type: "set-feedback"; message: string | null };

export const initialCreateForm: CreateFormState = {
  name: "",
  genre: "",
  tags: "",
  visibility: "private",
  confirmOwnership: false,
  confirmTrainingCost: false,
  isCreating: false,
};

export const initialEditForm: EditFormState = {
  id: null,
  name: "",
  genre: "",
  tags: "",
  visibility: "private",
};

export const initialUiState: UiState = {
  create: initialCreateForm,
  edit: initialEditForm,
  busyProfileId: null,
  feedback: null,
};

export function uiReducer(state: UiState, action: UiAction): UiState {
  switch (action.type) {
    case "set-create-field":
      return {
        ...state,
        create: { ...state.create, [action.field]: action.value },
      };
    case "reset-create-form":
      return {
        ...state,
        create: { ...initialCreateForm },
      };
    case "set-creating":
      return {
        ...state,
        create: { ...state.create, isCreating: action.value },
      };
    case "begin-edit":
      return {
        ...state,
        edit: {
          id: action.profile.id,
          name: action.profile.name,
          genre: action.profile.primaryGenre ?? "",
          tags: action.profile.tags.join(", "),
          visibility:
            action.profile.visibility === "workspace" ? "workspace" : "private",
        },
      };
    case "cancel-edit":
      return { ...state, edit: initialEditForm };
    case "set-edit-field":
      return {
        ...state,
        edit: { ...state.edit, [action.field]: action.value },
      };
    case "set-busy-profile":
      return { ...state, busyProfileId: action.profileId };
    case "set-feedback":
      return { ...state, feedback: action.message };
    default:
      return state;
  }
}

export function randomRequestId(): string {
  return crypto.randomUUID();
}

export function tagsFromInput(value: string): string[] {
  return value
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);
}
