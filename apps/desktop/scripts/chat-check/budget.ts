/** Keeps the cost of a run under a limit, also while several requests are on their way. */
export class Budget {
  spentUsd = 0;
  private heldUsd = 0;
  private running = 0;
  private waiting: (() => void)[] = [];

  constructor(private readonly limitUsd: number) {
    // Nothing is ever over a limit that is no number.
    if (!Number.isFinite(limitUsd) || limitUsd < 0) throw new Error("The limit has to be an amount in dollars, such as 3.");
  }

  /** Runs a request that can cost up to `mostUsd`, once there is room for it. `run` returns what it really cost. */
  async spend(mostUsd: number, run: () => Promise<number>): Promise<void> {
    while (this.spentUsd + this.heldUsd + mostUsd > this.limitUsd) {
      if (this.running === 0) throw new Error(`The budget of $${this.limitUsd} is used up.`);
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    }
    this.heldUsd += mostUsd;
    this.running += 1;
    // A request that failed may have been charged for.
    let cost = mostUsd;
    try {
      cost = await run();
    } finally {
      this.heldUsd -= mostUsd;
      this.running -= 1;
      this.spentUsd += cost;
      for (const wake of this.waiting.splice(0)) wake();
    }
  }
}
