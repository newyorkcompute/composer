// @vitest-environment jsdom
import "../../../test/setup-react";
import { useState } from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Toaster } from "@composer/ui/components/toast";
import { mockComposerApi } from "../../../test/composer-api";
import { FeedbackDialog } from "./FeedbackDialog";

const send = vi.fn();

function Editor() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Open</button>
      <FeedbackDialog open={open} onOpenChange={setOpen} />
      <Toaster />
    </>
  );
}

const messageField = () => screen.findByRole<HTMLTextAreaElement>("textbox", { name: "Your feedback" });
/** The toasts have an alert of their own, which is empty. */
const problem = () => within(screen.getByRole("dialog")).findByRole("alert");
const click = async (name: string) => userEvent.click(await screen.findByRole("button", { name }));

describe("FeedbackDialog", () => {
  beforeEach(async () => {
    send.mockReset().mockResolvedValue(undefined);
    window.composer = mockComposerApi({ feedback: { send } });
    render(<Editor />);
    await click("Open");
  });

  it("sends what was typed, then thanks and starts empty again", async () => {
    await userEvent.click(await screen.findByRole("radio", { name: "An idea" }));
    await userEvent.type(await messageField(), " Add swing ");
    await userEvent.type(screen.getByRole("textbox", { name: /^Email/ }), "sam@example.com");
    await click("Send");

    expect(send).toHaveBeenCalledExactlyOnceWith({
      id: expect.any(String),
      topic: "An idea",
      message: "Add swing",
      email: "sam@example.com",
    });
    expect(await screen.findByText("Thanks for your feedback")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    await click("Open");
    expect((await messageField()).value).toBe("");
  });

  it("keeps the text when sending fails, and tries again as the same feedback", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    send.mockRejectedValueOnce(new Error("offline"));
    await userEvent.type(await messageField(), "It crashed");
    await click("Send");
    expect(await problem()).toHaveTextContent("Unable to send");

    await click("Cancel");
    await click("Open");
    expect((await messageField()).value).toBe("It crashed");
    await click("Send");
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
  });

  it("takes no changes while it is sending, so none are lost", async () => {
    let arrive = () => {};
    send.mockReturnValue(new Promise<void>((resolve) => (arrive = resolve)));
    await userEvent.type(await messageField(), "It crashed");
    await click("Send");

    await userEvent.type(await messageField(), " twice");
    await userEvent.click(screen.getByRole("radio", { name: "An idea" }));
    expect((await messageField()).value).toBe("It crashed");
    expect(screen.getByRole("radio", { name: "An idea" })).not.toBeChecked();

    arrive();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("asks for a message and a whole email address first", async () => {
    await click("Send");
    expect(await problem()).toHaveTextContent("Write your feedback first.");
    expect(await messageField()).toHaveFocus();

    await userEvent.type(await messageField(), "It crashed");
    await userEvent.type(screen.getByRole("textbox", { name: /^Email/ }), "sam@");
    await click("Send");
    expect(await problem()).toHaveTextContent("Enter an email address");
    expect(send).not.toHaveBeenCalled();
  });
});
