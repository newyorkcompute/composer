import { MusicCancelledError } from "@composer/desktop/shared/music-errors";
import { MusicGenerationError } from "@composer/desktop/shared/music-generation-failure";
import { FINETUNE_PROFILE_VERIFICATION_TTL_MS } from "@composer/desktop/shared/music-finetune-constants";
import {
  isFinetuneProfileNotFoundFailure,
  isMusicFinetuneOwnedByUser,
  isMusicFinetuneProviderFailureEnvelope,
  isMusicFinetuneSelectable,
  musicFinetuneSetSelectionRequestSchema,
  normalizeFinetuneStrength,
  type MusicFinetune,
  type MusicFinetuneProviderFailureEnvelope,
  type MusicFinetuneSelection,
  type MusicFinetuneSetSelectionRequest,
} from "@composer/desktop/shared/music-finetune-schema";
import { MusicFinetuneService } from "./music-finetune-service";
import { MusicFinetuneSelectionStore } from "./music-finetune-selection-store";
import { MusicNotConfiguredError } from "./music-service";

export type ResolvedMusicFinetuneSelection = MusicFinetuneSelection;

type VerificationCacheEntry = {
  verifiedAt: number;
  profile: MusicFinetune;
};

type PreparedSelection = {
  selection: MusicFinetuneSelection;
  profile: MusicFinetune;
};

export class MusicFinetuneSelectionService {
  private readonly verificationCache = new Map<string, VerificationCacheEntry>();
  private mutationChain: Promise<void> = Promise.resolve();

  constructor(
    private readonly store: MusicFinetuneSelectionStore,
    private readonly finetuneService: MusicFinetuneService,
    private readonly now: () => number = Date.now,
  ) {}

  private enqueueMutation<T>(operation: () => Promise<T>): Promise<T> {
    const mutationPromise = this.mutationChain
      .catch(() => undefined)
      .then(operation);
    this.mutationChain = mutationPromise.then(
      () => undefined,
      () => undefined,
    );
    return mutationPromise;
  }

  private waitForMutations(): Promise<void> {
    return this.mutationChain.catch(() => undefined);
  }

  async getSelection(): Promise<MusicFinetuneSelection | null> {
    await this.waitForMutations();
    return this.store.get();
  }

  async clearSelection(): Promise<void> {
    return this.enqueueMutation(async () => {
      this.verificationCache.clear();
      await this.store.clear();
    });
  }

  async clearSelectionIfMatches(
    expectedFinetuneId: string,
  ): Promise<MusicFinetuneSelection | null> {
    return this.enqueueMutation(async () => {
      const current = await this.store.get();
      if (current?.finetuneId !== expectedFinetuneId) {
        return current;
      }
      this.verificationCache.delete(expectedFinetuneId);
      await this.store.clear();
      return null;
    });
  }

  invalidateVerification(finetuneId?: string): void {
    if (finetuneId) {
      this.verificationCache.delete(finetuneId);
      return;
    }
    this.verificationCache.clear();
  }

  private prepareSelection(
    request: MusicFinetuneSetSelectionRequest,
  ): Promise<PreparedSelection> {
    return this.finetuneService
      .getFinetune(request.finetuneId)
      .then((profile) => {
        if (profile instanceof MusicCancelledError) {
          throw profile;
        }
        if (isMusicFinetuneProviderFailureEnvelope(profile)) {
          throw new MusicGenerationError(profile.message, {
            requestId: profile.requestId,
          });
        }
        if (!isMusicFinetuneSelectable(profile)) {
          throw new MusicGenerationError(
            "Only completed sound profiles can be selected for generation.",
          );
        }
        return {
          selection: {
            finetuneId: request.finetuneId,
            strength: request.strength,
          },
          profile,
        };
      });
  }

  async setSelection(input: unknown): Promise<MusicFinetuneSelection> {
    const request = musicFinetuneSetSelectionRequestSchema.parse(input);
    const prepared = this.prepareSelection(request);

    return this.enqueueMutation(async () => {
      const { selection, profile } = await prepared;
      await this.store.set(selection);
      this.verificationCache.set(request.finetuneId, {
        verifiedAt: this.now(),
        profile,
      });
      return selection;
    });
  }

  async resolveForGeneration(): Promise<MusicFinetuneSelection | null> {
    await this.waitForMutations();
    const selection = await this.store.get();
    if (!selection) {
      return null;
    }

    const requestedId = selection.finetuneId;
    const cached = this.verificationCache.get(requestedId);
    if (
      cached &&
      this.now() - cached.verifiedAt <= FINETUNE_PROFILE_VERIFICATION_TTL_MS &&
      isMusicFinetuneSelectable(cached.profile)
    ) {
      return this.readCurrentSelectionIfUnchanged(requestedId);
    }

    const profile = await this.finetuneService.getFinetune(requestedId);
    if (profile instanceof MusicCancelledError) {
      throw profile;
    }
    if (isMusicFinetuneProviderFailureEnvelope(profile)) {
      this.verificationCache.delete(requestedId);
      throw new MusicGenerationError(
        "Selected sound profile could not be verified. Open Settings to refresh or clear your selection.",
        { requestId: profile.requestId },
      );
    }
    if (!isMusicFinetuneSelectable(profile)) {
      this.verificationCache.delete(requestedId);
      throw new MusicGenerationError(
        `Selected sound profile "${profile.name}" is ${profile.status}. Choose a completed profile or clear your selection.`,
      );
    }

    this.verificationCache.set(requestedId, {
      verifiedAt: this.now(),
      profile,
    });
    return this.readCurrentSelectionIfUnchanged(requestedId);
  }

  async clearSelectionIfDeleted(finetuneId: string): Promise<void> {
    await this.clearSelectionIfMatches(finetuneId);
  }

  async reconcileSelectionAfterSuccessfulList(): Promise<boolean> {
    await this.waitForMutations();
    const selection = await this.store.get();
    if (!selection) {
      return false;
    }

    const profile = await this.finetuneService.getFinetune(selection.finetuneId);
    if (profile instanceof MusicCancelledError) {
      return false;
    }
    if (isMusicFinetuneProviderFailureEnvelope(profile)) {
      if (!isFinetuneProfileNotFoundFailure(profile)) {
        return false;
      }
      return this.enqueueMutation(async () => {
        const current = await this.store.get();
        if (current?.finetuneId !== selection.finetuneId) {
          return false;
        }
        this.verificationCache.delete(selection.finetuneId);
        await this.store.clear();
        return true;
      });
    }

    if (isMusicFinetuneSelectable(profile)) {
      this.verificationCache.set(selection.finetuneId, {
        verifiedAt: this.now(),
        profile,
      });
    } else {
      this.verificationCache.delete(selection.finetuneId);
    }
    return false;
  }

  async assertOwnedProfile(
    finetuneId: string,
  ): Promise<
    MusicFinetune | MusicFinetuneProviderFailureEnvelope | MusicCancelledError
  > {
    const profile = await this.finetuneService.getFinetune(finetuneId);
    if (profile instanceof MusicCancelledError) {
      return profile;
    }
    if (isMusicFinetuneProviderFailureEnvelope(profile)) {
      return profile;
    }
    if (!isMusicFinetuneOwnedByUser(profile)) {
      throw new MusicGenerationError(
        "Only your own sound profiles can be changed or deleted.",
      );
    }
    return profile;
  }

  private async readCurrentSelectionIfUnchanged(
    requestedId: string,
  ): Promise<MusicFinetuneSelection | null> {
    await this.waitForMutations();
    const current = await this.store.get();
    if (!current) {
      return null;
    }
    if (current.finetuneId !== requestedId) {
      return this.resolveForGeneration();
    }
    return current;
  }
}

export function finetuneSelectionToProviderFields(
  selection: MusicFinetuneSelection | null | undefined,
): Record<string, unknown> {
  if (!selection) {
    return {};
  }
  return {
    finetune_id: selection.finetuneId,
    finetune_strength: normalizeFinetuneStrength(selection.strength),
  };
}

export function finetuneSelectionToSuccessMetadata(
  selection: MusicFinetuneSelection | null | undefined,
): Pick<MusicFinetuneSelection, "finetuneId" | "strength"> | undefined {
  if (!selection) {
    return undefined;
  }
  return {
    finetuneId: selection.finetuneId,
    strength: normalizeFinetuneStrength(selection.strength),
  };
}

export { MusicNotConfiguredError };
