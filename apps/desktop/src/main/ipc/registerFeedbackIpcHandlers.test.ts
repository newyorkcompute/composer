import { beforeEach, describe, expect, it, vi } from "vitest";

import { FEEDBACK_MAX_LENGTH } from "../../shared/feedback";
import { IPC_CHANNELS } from "../../shared/ipc";
import { handlers, invoke, rejectUntrusted } from "../../test/ipc-handlers";
import { registerFeedbackIpcHandlers } from "./registerFeedbackIpcHandlers";

vi.mock("electron", async () => ({
  ipcMain: (await import("../../test/ipc-handlers")).ipcMain,
}));

const trustedWindow = vi.fn();
const sendToPostHog = vi.fn();
const feedback = { id: "3f0c4d2e-6a57-4b8f-9d43-0a4b7a7f2c11", message: "Add swing" };
const send = async (request: unknown) => invoke(IPC_CHANNELS.feedbackSend, request);

describe("registerFeedbackIpcHandlers", () => {
  beforeEach(() => {
    handlers.clear();
    trustedWindow.mockReset();
    sendToPostHog.mockReset();
    registerFeedbackIpcHandlers(trustedWindow, { send: sendToPostHog } as never);
  });

  it("sends only feedback that the form can make", async () => {
    await send(feedback);
    expect(sendToPostHog).toHaveBeenCalledExactlyOnceWith(feedback);

    await expect(send({ ...feedback, message: " " })).rejects.toThrow();
    await expect(send({ ...feedback, message: "a".repeat(FEEDBACK_MAX_LENGTH + 1) })).rejects.toThrow();
    await expect(send({ ...feedback, song: {} })).rejects.toThrow();
    expect(sendToPostHog).toHaveBeenCalledOnce();
  });

  it("tells the form when sending failed", async () => {
    sendToPostHog.mockRejectedValue(new Error("PostHog answered 503"));
    await expect(send(feedback)).rejects.toThrow("503");
  });

  it("sends nothing for another page", async () => {
    rejectUntrusted(trustedWindow);
    await expect(send(feedback)).rejects.toThrow(/untrusted/);
    expect(sendToPostHog).not.toHaveBeenCalled();
  });
});
