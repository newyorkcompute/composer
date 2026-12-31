import type { McpToolCaller } from "../../shared/mcp-rpc";
import { isPaidCall, MAX_PAID_CALLS } from "../../shared/paid-calls";

const HOUR_MS = 60 * 60_000;
/** After a no, so that an app that keeps trying can't wear the user down. */
const REFUSED_MS = 10 * 60_000;

export interface ApprovalQuestion {
  message: string;
  detail: string;
  yes: string;
}

type CallTool = McpToolCaller["callTool"];

const REFUSED = {
  ok: false,
  status: "declined",
  error: "The user said no in Composer, so nothing was spent. Composer refuses paid requests for 10 minutes after that. Don't try again unless they ask you to.",
};

const spliceQuestion = (output: unknown): string | null => {
  const { status, message } = (output ?? {}) as { status?: unknown; message?: unknown };
  return status === "confirmation-required" && typeof message === "string" ? message : null;
};

/**
 * Runs the tool calls of other apps, and asks the user in Composer's own window before one uses a
 * Splice credit or goes past the limit on paid calls. Another app can only claim that its user
 * agreed, and text in someone else's song could talk it into that.
 */
export class OtherAppCalls {
  private paidAt: number[] = [];
  private refusedUntil = 0;
  /** One question at a time. */
  private questions: Promise<unknown> = Promise.resolve();

  /** `ask` resolves to whether the user agreed. */
  constructor(private readonly ask: (question: ApprovalQuestion) => Promise<boolean>) {}

  /** The limits are shared by every app that is guarded here. */
  guard({ callTool }: McpToolCaller): McpToolCaller {
    return {
      callTool: async (name, input) => {
        if (name === "addSpliceSound") return this.addSpliceSound(callTool, input);
        if (isPaidCall(name, input) && !(await this.inTurn(() => this.mayPay()))) return REFUSED;
        return callTool(name, input);
      },
    };
  }

  private async addSpliceSound(callTool: CallTool, input: unknown): Promise<unknown> {
    const callWith = (confirmCredit: boolean) =>
      callTool("addSpliceSound", { ...(input as object), confirmCredit });
    return this.inTurn(async () => {
      if (this.isRefusing()) return REFUSED;
      const output = await callWith(false);
      const message = spliceQuestion(output);
      if (!message) return output;
      const isAgreed = await this.askOnce({
        message: "Use a Splice credit?",
        detail: `Another app connected to Composer asks for this. ${message}`,
        yes: "Use Credit",
      });
      return isAgreed ? callWith(true) : REFUSED;
    });
  }

  private async mayPay(): Promise<boolean> {
    if (this.isRefusing()) return false;
    this.paidAt = this.paidAt.filter((time) => time > Date.now() - HOUR_MS);
    if (this.paidAt.length >= MAX_PAID_CALLS) {
      const isAgreed = await this.askOnce({
        message: `Allow ${MAX_PAID_CALLS} more paid requests?`,
        detail: `Another app connected to Composer made ${MAX_PAID_CALLS} paid requests in the last hour, and wants to make more.`,
        yes: "Allow",
      });
      if (!isAgreed) return false;
      this.paidAt = [];
    }
    this.paidAt.push(Date.now());
    return true;
  }

  private isRefusing(): boolean {
    return Date.now() < this.refusedUntil;
  }

  /** A no holds for a while, for every paid call. */
  private async askOnce(question: ApprovalQuestion): Promise<boolean> {
    const isAgreed = await this.ask(question);
    if (!isAgreed) this.refusedUntil = Date.now() + REFUSED_MS;
    return isAgreed;
  }

  private inTurn<T>(task: () => Promise<T>): Promise<T> {
    const result = this.questions.then(task);
    this.questions = result.catch(() => undefined);
    return result;
  }
}
