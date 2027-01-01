// @vitest-environment jsdom
import "../../../test/setup-react";
import { createEvent, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { UIMessage } from "ai";
import { beforeEach, expect, it, vi } from "vitest";

import { mockComposerApi } from "../../../test/composer-api";
import { DEMO_PROJECT } from "@composer/song/demo";
import { createInitialStore } from "@composer/song/store";

const chat = vi.hoisted(() => ({
  messages: [] as unknown[],
  earlierMessages: [],
  chatEndIds: new Set(),
  error: undefined as Error | undefined,
  isBusy: false,
  cost: { chatUsd: 0, musicUsd: 0, hasUnpriced: false },
  sendChatMessage: vi.fn(),
  retryLastTurn: vi.fn(),
  isLastOutside: false,
  hasOutsideMessages: false,
  trustOutsideMessages: vi.fn(),
  stop: vi.fn(),
  clearError: vi.fn(),
  canGoBackTo: (id: string) => id === "1",
  goBackTo: vi.fn(),
  undone: null as unknown,
  bringBackUndone: vi.fn(),
}));

vi.mock("@/hooks/useComposerChat", () => ({ useComposerChat: () => ({ ...chat }) }));
vi.mock("@/hooks/useProjectStore", () => ({
  useProjectStore: () => ({
    store: createInitialStore(DEMO_PROJECT),
    dispatch: vi.fn(),
    projectGeneration: 0,
  }),
}));
vi.mock("@/hooks/useAgentAvailability", () => ({
  useAgentAvailability: () => ({ availability: { status: "configured" }, refresh: vi.fn() }),
}));
vi.mock("@/hooks/useComposerBusy", () => ({ useComposerBusy: () => false }));

vi.mock("@/lib/agent/read-picture", async (original) => ({
  ...(await original<typeof import("@/lib/agent/read-picture")>()),
  readPicture: async (file: File) => {
    if (file.name === "broken.png") throw new Error("Couldn’t open “broken.png”.");
    return pictureOf(file.name);
  },
}));

import { ChatPanel } from "./ChatPanel";

const pictureOf = (name: string) => ({
  type: "file" as const,
  mediaType: "image/webp",
  url: `data:image/webp;base64,${name}`,
});
const file = (name: string, type = "image/png") => new File(["x"], name, { type });
const transfer = (files: File[], text?: string) => ({
  files,
  items: files.map(({ type }) => ({ kind: "file", type })),
  types: text ? ["text/plain", "Files"] : ["Files"],
  getData: () => text ?? "",
});

function renderPanel() {
  const noop = vi.fn();
  render(
    <ChatPanel
      audioTarget={null}
      onAudioTargetClear={noop}
      onAudioInpaintTargetClear={noop}
      onAudioReferenceConditioningTargetClear={noop}
    />,
  );
  return { user: userEvent.setup(), box: screen.getByLabelText("Composer prompt") };
}

const drafts = () => screen.queryAllByRole("button", { name: /^Remove picture/ });
const lastSent = () => chat.sendChatMessage.mock.lastCall;

beforeEach(() => {
  window.composer = mockComposerApi();
  chat.isBusy = false;
  chat.messages = [];
  chat.undone = null;
  chat.sendChatMessage.mockReset();
});

it("sends a pasted picture with the message, then starts afresh", async () => {
  const { user, box } = renderPanel();
  await user.type(box, "Play this");
  fireEvent.paste(box, { clipboardData: transfer([file("a")]) });
  await screen.findByRole("button", { name: "Remove picture 1" });
  await user.click(screen.getByRole("button", { name: "Send message" }));
  expect(lastSent()?.[0]).toBe("Play this");
  expect(lastSent()?.[2]).toEqual([pictureOf("a")]);
  expect(drafts()).toHaveLength(0);
  expect(box).toHaveValue("");
});

it("leaves a paste that has text to the text box", () => {
  const { box } = renderPanel();
  const paste = createEvent.paste(box, { clipboardData: transfer([file("a")], "Cm7") });
  fireEvent(box, paste);
  expect(paste.defaultPrevented).toBe(false);
});

it("takes a picture file copied in Finder, which comes with its name as text", async () => {
  const { box } = renderPanel();
  fireEvent.paste(box, { clipboardData: transfer([file("a.png")], "a.png") });
  expect(await screen.findByRole("button", { name: "Remove picture 1" })).toBeVisible();
});

it("takes pictures dropped on the chat, and leaves MIDI and several audio files to the editor", async () => {
  const { user, box } = renderPanel();
  const panel = screen.getByLabelText("Composer assistant");
  // Not prevented, so that the editor imports them.
  const wav = file("a.wav", "audio/wav");
  for (const files of [[wav, wav], [wav, file("a")], [file("a.mid", "audio/midi")]]) {
    expect(fireEvent.dragOver(panel, { dataTransfer: transfer(files) })).toBe(true);
    expect(fireEvent.drop(panel, { dataTransfer: transfer(files) })).toBe(true);
  }
  fireEvent.dragOver(panel, { dataTransfer: transfer([file("a")]) });
  expect(box).toHaveAttribute("placeholder", "Drop the picture here…");
  expect(fireEvent.drop(panel, { dataTransfer: transfer([file("a")]) })).toBe(false);
  await screen.findByRole("button", { name: "Remove picture 1" });
  expect(box).toHaveAttribute("placeholder", "Ask Composer anything…");
  await user.click(screen.getByRole("button", { name: "Send message" }));
  expect(lastSent()?.[0]).toBe("");
});

it("takes four pictures at most, and says so", async () => {
  const { user } = renderPanel();
  await user.upload(screen.getByLabelText("Pictures"), ["a", "b", "c", "d", "e"].map((name) => file(name)));
  expect(await screen.findByText("You can send 4 pictures with a message.")).toBeVisible();
  expect(drafts()).toHaveLength(4);
  await user.click(drafts()[0]!);
  expect(drafts()).toHaveLength(3);
});

it("says when a picture can't be opened", async () => {
  const { user } = renderPanel();
  await user.upload(screen.getByLabelText("Pictures"), file("broken.png"));
  expect(await screen.findByText("Couldn’t open “broken.png”.")).toBeVisible();
  expect(drafts()).toHaveLength(0);
});

it("puts a suggestion in the box, in place of the last but not of the user's own words", async () => {
  const { user, box } = renderPanel();
  fireEvent.paste(box, { clipboardData: transfer([file("a")]) });
  await screen.findByRole("button", { name: "Remove picture 1" });
  const [first, second] = within(screen.getByRole("log")).getAllByRole("button");
  await user.click(first!);
  await user.click(second!);
  expect(box).toHaveValue(second!.textContent);
  expect(box).toHaveFocus();
  expect(chat.sendChatMessage).not.toHaveBeenCalled();
  expect(drafts()).toHaveLength(1);
  await user.type(box, ", but slower");
  await user.click(first!);
  expect(box).toHaveValue(`${second!.textContent}, but slower\n${first!.textContent}`);
  await user.click(second!);
  expect(box).toHaveValue(`${second!.textContent}, but slower`);
});

it("shows sent pictures, and puts them back in the box to edit", async () => {
  chat.messages = [{ id: "1", role: "user", parts: [pictureOf("a")] }] satisfies UIMessage[];
  const { user } = renderPanel();
  expect(screen.getByRole("img", { name: "Attachment 1" })).toHaveAttribute("src", pictureOf("a").url);
  await user.click(screen.getByRole("button", { name: "Edit" }));
  await user.click(screen.getByRole("button", { name: "Edit" }));
  expect(drafts()).toHaveLength(1);
});

it("clears the box when a request with a picture is brought back", async () => {
  const request: UIMessage = { id: "1", role: "user", parts: [pictureOf("a")] };
  const reply = {
    id: "2",
    role: "assistant",
    parts: [
      { type: "tool-setKey", toolCallId: "call", state: "output-available", input: {}, output: { changes: ["Key: C to D"] } },
    ],
  } as UIMessage;
  chat.messages = [request, reply];
  chat.goBackTo.mockResolvedValue(true);
  chat.bringBackUndone.mockResolvedValue(true);
  chat.undone = { messages: [request], changes: [] };
  const { user } = renderPanel();
  await user.click(screen.getByRole("button", { name: "Go back to before this" }));
  expect(drafts()).toHaveLength(1);
  expect(screen.getByText("You went back to before “Picture”")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Bring it all back" }));
  expect(drafts()).toHaveLength(0);
});

it("counts pictures that are still being read, and says when one is left out", async () => {
  const { box } = renderPanel();
  fireEvent.paste(box, { clipboardData: transfer(["a", "b", "c"].map((name) => file(name))) });
  fireEvent.paste(box, { clipboardData: transfer(["d", "e"].map((name) => file(name))) });
  expect(await screen.findByText("You can send 4 pictures with a message.")).toBeVisible();
  expect(drafts()).toHaveLength(4);
});

it("doesn't hold up a full message to read a fifth picture", async () => {
  const { box } = renderPanel();
  fireEvent.paste(box, { clipboardData: transfer(["a", "b", "c", "d"].map((name) => file(name))) });
  await screen.findByRole("button", { name: "Remove picture 4" });
  fireEvent.paste(box, { clipboardData: transfer([file("e")]) });
  expect(screen.getByRole("button", { name: "Send message" })).toBeEnabled();
  expect(screen.getByText("You can send 4 pictures with a message.")).toBeVisible();
  expect(drafts()).toHaveLength(4);
});

it("puts a message's own pictures back first when the box is full", async () => {
  chat.messages = [{ id: "1", role: "user", parts: [pictureOf("old")] }] satisfies UIMessage[];
  const { user, box } = renderPanel();
  fireEvent.paste(box, { clipboardData: transfer(["a", "b", "c", "d"].map((name) => file(name))) });
  await screen.findByRole("button", { name: "Remove picture 4" });
  await user.click(screen.getByRole("button", { name: "Edit" }));
  expect(screen.getByText("You can send 4 pictures with a message.")).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Send message" }));
  expect(lastSent()?.[2]).toEqual(["old", "a", "b", "c"].map(pictureOf));
});

it("keeps the whole message when its pictures changed before a request is brought back", async () => {
  const words = { type: "text" as const, text: "Play this" };
  chat.undone = { messages: [{ id: "1", role: "user", parts: [pictureOf("a"), words] }], changes: [] };
  chat.bringBackUndone.mockResolvedValue(true);
  const { user, box } = renderPanel();
  await user.type(box, "Play this");
  fireEvent.paste(box, { clipboardData: transfer([file("b")]) });
  await screen.findByRole("button", { name: "Remove picture 1" });
  await user.click(screen.getByRole("button", { name: "Bring it all back" }));
  expect(box).toHaveValue("Play this");
  expect(drafts()).toHaveLength(1);
});

it("keeps a waiting message in line when its picture doesn't fit in the box", async () => {
  chat.isBusy = true;
  const { user, box } = renderPanel();
  fireEvent.paste(box, { clipboardData: transfer([file("e")]) });
  await screen.findByRole("button", { name: /^Remove picture/ });
  await user.type(box, "Like this{Enter}");
  fireEvent.paste(box, { clipboardData: transfer(["a", "b", "c", "d"].map((name) => file(name))) });
  await screen.findByRole("button", { name: "Remove picture 4" });
  await user.click(screen.getByRole("button", { name: "Edit message" }));
  expect(screen.getByText("You can send 4 pictures with a message.")).toBeVisible();
  expect(drafts()).toHaveLength(4);
  expect(screen.getByRole("region", { name: "Up next" })).toHaveTextContent("Like this");
});
