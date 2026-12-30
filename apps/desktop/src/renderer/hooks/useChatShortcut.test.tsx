// @vitest-environment jsdom
import "../../test/setup-react";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { useChatShortcut } from "./useChatShortcut";

const onOpen = vi.fn();
const onClose = vi.fn();

function Editor({ isOpen }: { isOpen: boolean }) {
  useChatShortcut({ isOpen, onOpen, onClose });
  return (
    <>
      <input aria-label="Track name" />
      <div role="dialog">
        <input aria-label="In a dialog" />
      </div>
      <aside className="editor-composer">
        <textarea aria-label="Chat" />
      </aside>
    </>
  );
}

const press = (name: string, held: KeyboardEventInit = { metaKey: true }) =>
  fireEvent.keyDown(screen.getByRole("textbox", { name }), { key: "i", ...held });

beforeEach(() => vi.clearAllMocks());

it("goes to the chat from anywhere else, and hides it from its own box", () => {
  const { rerender } = render(<Editor isOpen={false} />);
  press("Track name");
  expect(onOpen).toHaveBeenCalledOnce();
  rerender(<Editor isOpen />);
  press("Track name");
  expect(onOpen).toHaveBeenCalledTimes(2);
  expect(onClose).not.toHaveBeenCalled();
  press("Chat");
  expect(onClose).toHaveBeenCalledOnce();
});

it("goes by the key's place only where it gives no Latin letter", () => {
  render(<Editor isOpen={false} />);
  press("Track name", { key: "ш", code: "KeyI", ctrlKey: true });
  expect(onOpen).toHaveBeenCalledOnce();
  // Dvorak's Copy. False would mean that its default was prevented.
  expect(press("Track name", { key: "c", code: "KeyI", ctrlKey: true })).toBe(true);
  expect(onOpen).toHaveBeenCalledOnce();
});

it("leaves the letter, other shortcuts and dialogs alone", () => {
  render(<Editor isOpen />);
  press("Chat", {});
  press("Chat", { metaKey: true, altKey: true });
  press("In a dialog");
  expect(onOpen).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
});
