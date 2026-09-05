import { ipcMain } from "electron";

import { MusicCancelledError } from "@composer/desktop/shared/music-errors";
import { isMusicGenerationError } from "@composer/desktop/shared/music-generation-failure";
import {
  createMusicFinetuneCreateCancelledEnvelope,
  createMusicFinetuneCreateConfirmationRequiredEnvelope,
  isFinetuneProfileNotFoundFailure,
  isMusicFinetuneProviderFailureEnvelope,
  musicFinetuneClearSelectionRequestSchema,
  musicFinetuneCreateRequestSchema,
  musicFinetuneListFilterSchema,
  musicFinetuneUpdateRequestSchema,
} from "@composer/desktop/shared/music-finetune-schema";
import { musicRequestIdSchema } from "../../shared/music-generation-schema";
import { IPC_CHANNELS } from "../../shared/ipc";
import { MusicFinetuneService } from "../music-finetune-service";
import { MusicFinetuneSelectionService } from "../music-finetune-selection-service";
import { pickFinetuneTrainingFiles } from "../music-finetune-training-picker";
import { MusicRequestRegistry } from "../music-request-registry";
import { MusicNotConfiguredError } from "../music-service";
import type { TrustedWindow } from "./trusted-window";

const defaultFinetuneRequestRegistry = new MusicRequestRegistry();

function parseFinetuneRequestId(requestId: unknown): string {
  return musicRequestIdSchema.parse(requestId);
}

export function registerMusicFinetuneIpcHandlers(
  trustedWindow: TrustedWindow,
  finetuneService: MusicFinetuneService,
  selectionService: MusicFinetuneSelectionService,
  registry: MusicRequestRegistry = defaultFinetuneRequestRegistry,
): void {
  ipcMain.handle(
    IPC_CHANNELS.musicFinetuneList,
    async (event, input: unknown) => {
      trustedWindow(event);
      const filter = musicFinetuneListFilterSchema.parse(input);
      const page = await finetuneService.listFinetunes(filter);
      if (page instanceof MusicCancelledError) {
        throw page;
      }
      if (isMusicFinetuneProviderFailureEnvelope(page)) {
        return page;
      }
      await selectionService.reconcileSelectionAfterSuccessfulList();
      return page;
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.musicFinetuneGet,
    async (event, id: unknown) => {
      trustedWindow(event);
      if (typeof id !== "string") {
        throw new Error("Sound profile id must be a string.");
      }
      const profile = await finetuneService.getFinetune(id);
      if (profile instanceof MusicCancelledError) {
        throw profile;
      }
      return profile;
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.musicFinetuneCreate,
    async (event, input: unknown) => {
      trustedWindow(event);
      const request = musicFinetuneCreateRequestSchema.parse(input);
      const signal = registry.register(request.requestId);
      try {
        if (!request.confirmOwnership || !request.confirmTrainingCost) {
          return createMusicFinetuneCreateConfirmationRequiredEnvelope();
        }

        const parent = trustedWindow(event);
        const trainingFiles = await pickFinetuneTrainingFiles(parent, { signal });
        if (signal.aborted) {
          return createMusicFinetuneCreateCancelledEnvelope();
        }
        if (trainingFiles === null) {
          return createMusicFinetuneCreateCancelledEnvelope();
        }

        const outcome = await finetuneService
          .withSignal(signal)
          .createFinetune(request, trainingFiles);
        if (outcome instanceof MusicCancelledError) {
          return createMusicFinetuneCreateCancelledEnvelope();
        }
        return outcome;
      } catch (error) {
        if (error instanceof MusicCancelledError) {
          return createMusicFinetuneCreateCancelledEnvelope();
        }
        if (error instanceof MusicNotConfiguredError) {
          throw error;
        }
        if (isMusicGenerationError(error)) {
          return {
            kind: "music-finetune-provider-failure" as const,
            message: error.message,
            requestId: error.requestId,
          };
        }
        throw error;
      } finally {
        registry.release(request.requestId);
      }
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.musicFinetuneUpdate,
    async (event, input: unknown) => {
      trustedWindow(event);
      const request = musicFinetuneUpdateRequestSchema.parse(input);
      const owned = await selectionService.assertOwnedProfile(request.id);
      if (owned instanceof MusicCancelledError) {
        throw owned;
      }
      if (isMusicFinetuneProviderFailureEnvelope(owned)) {
        return owned;
      }

      const profile = await finetuneService.updateFinetune(input);
      if (profile instanceof MusicCancelledError) {
        throw profile;
      }
      if (isMusicFinetuneProviderFailureEnvelope(profile)) {
        return profile;
      }
      selectionService.invalidateVerification(request.id);
      return profile;
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.musicFinetuneDelete,
    async (event, id: unknown) => {
      trustedWindow(event);
      if (typeof id !== "string") {
        throw new Error("Sound profile id must be a string.");
      }
      const trimmedId = id.trim();
      const owned = await selectionService.assertOwnedProfile(trimmedId);
      if (owned instanceof MusicCancelledError) {
        throw owned;
      }
      if (isMusicFinetuneProviderFailureEnvelope(owned)) {
        if (isFinetuneProfileNotFoundFailure(owned)) {
          await selectionService.clearSelectionIfDeleted(trimmedId);
          selectionService.invalidateVerification(trimmedId);
          return { deleted: true };
        }
        return owned;
      }

      const outcome = await finetuneService.deleteFinetune(trimmedId);
      if (outcome instanceof MusicCancelledError) {
        throw outcome;
      }
      if (isMusicFinetuneProviderFailureEnvelope(outcome)) {
        return outcome;
      }
      await selectionService.clearSelectionIfDeleted(trimmedId);
      selectionService.invalidateVerification(trimmedId);
      return outcome;
    },
  );

  ipcMain.handle(IPC_CHANNELS.musicFinetuneGetSelection, (event) => {
    trustedWindow(event);
    return selectionService.getSelection();
  });

  ipcMain.handle(
    IPC_CHANNELS.musicFinetuneSetSelection,
    async (event, input: unknown) => {
      trustedWindow(event);
      try {
        return await selectionService.setSelection(input);
      } catch (error) {
        if (error instanceof MusicNotConfiguredError) {
          throw error;
        }
        if (isMusicGenerationError(error)) {
          return {
            kind: "music-finetune-provider-failure" as const,
            message: error.message,
            requestId: error.requestId,
          };
        }
        throw error;
      }
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.musicFinetuneClearSelection,
    async (event, input: unknown) => {
      trustedWindow(event);
      if (input === undefined || input === null) {
        await selectionService.clearSelection();
        return null;
      }
      const request = musicFinetuneClearSelectionRequestSchema.parse(input);
      return selectionService.clearSelectionIfMatches(request.expectedFinetuneId);
    },
  );

  ipcMain.handle(
    IPC_CHANNELS.musicFinetuneCancel,
    async (event, requestId: unknown) => {
      trustedWindow(event);
      registry.cancel(parseFinetuneRequestId(requestId));
    },
  );
}
