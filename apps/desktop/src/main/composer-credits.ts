import { CloudClient } from "@composer/cloud/cloud-client";
import { toCredits } from "@composer/cloud/credits";
import type { AiPayment, CreditsStatus } from "@composer/desktop/shared/credits";

import type { ComposerAccount } from "./composer-account";
import type { ProviderSelectionStore } from "./provider-selection-store";

const BALANCE_TIMEOUT_MS = 10_000;

export interface ComposerCreditsDeps {
  account: Pick<ComposerAccount, "serverUrl" | "getStatus" | "getAccessToken" | "onChange">;
  selection: Pick<ProviderSelectionStore<AiPayment>, "get" | "set">;
  onChange: (status: CreditsStatus) => void;
  fetch?: typeof fetch;
}

/** AI requests that go through Composer's server, and what is left to pay for them. */
export class ComposerCredits {
  private readonly client: CloudClient | null;

  constructor(private readonly deps: ComposerCreditsDeps) {
    const { account } = deps;
    this.client =
      account.serverUrl === null
        ? null
        : new CloudClient({
            baseUrl: account.serverUrl,
            getAccessToken: () => account.getAccessToken(),
            onPaid: () => void this.announce(),
            fetch: deps.fetch,
          });
    account.onChange(() => void this.announce());
  }

  async getStatus(): Promise<CreditsStatus> {
    if (!this.client || !(await this.isSignedIn())) return null;
    const [payment, credits] = await Promise.all([
      this.getPayment(),
      this.client.getCredits(AbortSignal.timeout(BALANCE_TIMEOUT_MS)).then(
        ({ totalMicros }) => toCredits(totalMicros),
        () => null,
      ),
    ]);
    return { payment, credits };
  }

  async setPayment(payment: AiPayment): Promise<CreditsStatus> {
    await this.deps.selection.set(payment);
    return this.getStatus();
  }

  /** The server to send AI requests to, or null when the user's own keys pay. */
  async activeClient(): Promise<Pick<CloudClient, "streamChat" | "lyria"> | null> {
    const isActive = (await this.isSignedIn()) && (await this.getPayment()) === "credits";
    return isActive ? this.client : null;
  }

  /** People sign in to use their credits, so those pay until they pick otherwise. */
  private async getPayment(): Promise<AiPayment> {
    return (await this.deps.selection.get()) ?? "credits";
  }

  private async isSignedIn(): Promise<boolean> {
    return this.client !== null && (await this.deps.account.getStatus()).email !== null;
  }

  private async announce(): Promise<void> {
    try {
      this.deps.onChange(await this.getStatus());
    } catch (error) {
      console.error("The credit balance could not be updated:", error);
    }
  }
}

