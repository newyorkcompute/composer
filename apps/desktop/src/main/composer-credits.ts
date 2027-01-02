import { CloudClient } from "@composer/cloud/cloud-client";
import { toCredits, type CreditBalance } from "@composer/cloud/credits";
import type { AiPayment, CreditsStatus } from "@composer/desktop/shared/credits";

import type { ComposerAccount } from "./composer-account";
import type { ProviderSelectionStore } from "./provider-selection-store";

const BALANCE_TIMEOUT_MS = 10_000;

export interface ComposerCreditsDeps {
  account: Pick<ComposerAccount, "serverUrl" | "getStatus" | "getAccessToken" | "onChange">;
  selection: Pick<ProviderSelectionStore<AiPayment>, "get" | "set">;
  /** Who pays until someone picks. Credits, unless this says otherwise. */
  defaultPayment?: AiPayment;
  onChange: (status: CreditsStatus) => void;
  /** A request was refused, because too few credits are left for it. */
  onRanOut?: () => void;
  fetch?: typeof fetch;
}

/** AI requests that go through Composer's server, and what is left to pay for them. */
export class ComposerCredits {
  private readonly client: CloudClient | null;
  /** The last balance our server gave for this account. */
  private balance: number | null = null;
  /** Whether our server said that credits can pay for ElevenLabs. Kept if a later look at the balance fails. */
  private hasElevenLabs = false;
  /** Whether our server takes songs for the website. Kept in the same way. */
  private takesSongs = false;
  /** The name on their page of the website. Kept in the same way. */
  private profileName: string | undefined;
  private latestRefresh = 0;

  constructor(private readonly deps: ComposerCreditsDeps) {
    const { account } = deps;
    this.client =
      account.serverUrl === null
        ? null
        : new CloudClient({
            baseUrl: account.serverUrl,
            getAccessToken: () => account.getAccessToken(),
            onPaid: () => void this.refreshBalance(),
            onRefused: (reason) => {
              if (reason === "no_credits") deps.onRanOut?.();
            },
            fetch: deps.fetch,
          });
    account.onChange((change) => {
      if (change === "name") return;
      this.balance = null;
      this.hasElevenLabs = false;
      this.takesSongs = false;
      this.profileName = undefined;
      void this.announce();
      void this.refreshBalance();
    });
  }

  /** Says who pays at once, because requests don't wait for the balance. That follows in `onChange`. */
  async getStatus(): Promise<CreditsStatus> {
    void this.refreshBalance();
    return this.currentStatus();
  }

  async setPayment(payment: AiPayment): Promise<CreditsStatus> {
    await this.deps.selection.set(payment);
    return this.getStatus();
  }

  /** The server to send AI requests to, or null when the user's own keys pay. */
  async activeClient(): Promise<Pick<CloudClient, "streamChat" | "transcribe" | "lyria"> | null> {
    const isActive = (await this.isSignedIn()) && (await this.getPayment()) === "credits";
    return isActive ? this.client : null;
  }

  /** The server to ask for ElevenLabs songs, or null when credits don't pay for them. */
  async elevenLabsClient(): Promise<Pick<CloudClient, "elevenLabsSong"> | null> {
    return this.hasElevenLabs && (await this.activeClient()) ? this.client : null;
  }

  /** The server to publish songs on, whoever pays for AI. Null when signed out. */
  async songsClient(): Promise<Pick<CloudClient, "publishSong"> | null> {
    return (await this.isSignedIn()) ? this.client : null;
  }

  /** People sign in to use their credits, so those pay until they pick otherwise. */
  private async getPayment(): Promise<AiPayment> {
    return (await this.deps.selection.get()) ?? this.deps.defaultPayment ?? "credits";
  }

  private async isSignedIn(): Promise<boolean> {
    return this.client !== null && (await this.deps.account.getStatus()).email !== null;
  }

  private async currentStatus(): Promise<CreditsStatus> {
    if (!(await this.isSignedIn())) return null;
    return {
      payment: await this.getPayment(),
      credits: this.balance,
      ...(this.hasElevenLabs && { elevenLabs: true }),
      ...(this.takesSongs && { songs: true }),
      ...(this.profileName && { profileName: this.profileName }),
    };
  }

  private async refreshBalance(): Promise<void> {
    const refresh = ++this.latestRefresh;
    const balance = await this.fetchBalance().catch(() => null);
    // A slower answer to an earlier question is out of date, or about another account.
    if (refresh !== this.latestRefresh) return;
    this.balance = balance && toCredits(balance.totalMicros);
    if (balance) {
      this.hasElevenLabs = balance.elevenLabs ?? false;
      this.takesSongs = balance.songs ?? false;
      this.profileName = balance.profileName;
    }
    await this.announce();
  }

  private async fetchBalance(): Promise<CreditBalance | null> {
    if (!this.client || !(await this.isSignedIn())) return null;
    return this.client.getCredits(AbortSignal.timeout(BALANCE_TIMEOUT_MS));
  }

  private async announce(): Promise<void> {
    try {
      this.deps.onChange(await this.currentStatus());
    } catch (error) {
      console.error("The credit balance could not be updated:", error);
    }
  }
}
