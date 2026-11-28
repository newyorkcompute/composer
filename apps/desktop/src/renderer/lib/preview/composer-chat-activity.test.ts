import { describe, expect, it } from "vitest";

import {
  beginEditorControlBusy,
  endEditorControlBusy,
  getComposerChatBusy,
  setComposerChatBusy,
} from "./composer-chat-activity";

describe("composer chat activity", () => {
  it("stays busy until chat and editor control calls are both idle", () => {
    setComposerChatBusy(false);
    expect(getComposerChatBusy()).toBe(false);

    setComposerChatBusy(true);
    beginEditorControlBusy();
    beginEditorControlBusy();
    setComposerChatBusy(false);
    expect(getComposerChatBusy()).toBe(true);

    endEditorControlBusy();
    expect(getComposerChatBusy()).toBe(true);
    endEditorControlBusy();
    expect(getComposerChatBusy()).toBe(false);
  });
});
