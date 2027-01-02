// @vitest-environment jsdom
import "../../../test/setup-react";
import { useState } from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import type { Project } from "@composer/song";
import { DEMO_PROJECT } from "@composer/song/demo";
import { mockComposerApi } from "../../../test/composer-api";
import { shrinkPicture } from "@composer/ui/lib/shrink-picture";
import { PublishSongDialog } from "./PublishSongDialog";

vi.mock("@composer/ui/lib/shrink-picture");

const onPublish = vi.fn();

function Editor({ project = DEMO_PROJECT }: { project?: Project }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Open</button>
      <PublishSongDialog project={project} open={open} onOpenChange={setOpen} onPublish={onPublish} />
    </>
  );
}

const click = async (name: string) => userEvent.click(await screen.findByRole("button", { name }));
const titleField = () => screen.findByRole("textbox", { name: "Title" });

beforeEach(() => {
  onPublish.mockReset().mockResolvedValue(true);
  window.composer = mockComposerApi({
    account: { getStatus: vi.fn().mockResolvedValue({ isAvailable: true, email: "mara@example.com", name: "Mara Voss" }) },
  });
});

it("publishes with the song's name and theirs, once they say that they may", async () => {
  render(<Editor />);
  await click("Open");
  await waitFor(() => expect(screen.getByRole("textbox", { name: /^Your name/ })).toHaveValue("Mara Voss"));
  await userEvent.click(screen.getByRole("radio", { name: "Van by the sea" }));
  await userEvent.click(screen.getByRole("radio", { name: "Only people with the link" }));
  await userEvent.type(screen.getByRole("textbox", { name: /^Genre/ }), "House");
  await userEvent.type(await titleField(), "{Enter}");
  expect(onPublish).not.toHaveBeenCalled();

  await userEvent.click(screen.getByRole("checkbox", { name: /^I made this song/ }));
  await click("Publish");
  expect(onPublish).toHaveBeenCalledExactlyOnceWith({
    artistName: "Mara Voss",
    title: DEMO_PROJECT.name,
    description: "",
    lyrics: "",
    genre: "House",
    cover: "only-loud",
    isListed: false,
    hasRights: true,
  });
});

it("publishes with their own picture, unless they go back to one of ours", async () => {
  vi.mocked(shrinkPicture).mockResolvedValue(new Blob(["small"]));
  onPublish.mockResolvedValue(false);
  render(<Editor />);
  await click("Open");
  await waitFor(() => expect(screen.getByRole("textbox", { name: /^Your name/ })).toHaveValue("Mara Voss"));
  await userEvent.upload(screen.getByLabelText("Your own picture"), new File(["x"], "me.png", { type: "image/png" }));
  expect(await screen.findByRole("radio", { name: "Your own picture" })).toBeChecked();
  await userEvent.click(screen.getByRole("checkbox"));
  await click("Publish");
  expect(onPublish).toHaveBeenLastCalledWith(expect.objectContaining({ coverPicture: btoa("small") }));

  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await click("Open");
  await userEvent.click(await screen.findByRole("radio", { name: "Van by the sea" }));
  await click("Publish");
  expect(onPublish).toHaveBeenLastCalledWith(expect.objectContaining({ cover: "only-loud", coverPicture: undefined }));
});

it("waits for a picture that is still being read, unless they pick another cover", async () => {
  const finish: ((picture: Blob) => void)[] = [];
  vi.mocked(shrinkPicture).mockImplementation(() => new Promise((resolve) => finish.push(resolve)));
  render(<Editor />);
  await click("Open");
  await waitFor(() => expect(screen.getByRole("textbox", { name: /^Your name/ })).toHaveValue("Mara Voss"));
  await userEvent.click(screen.getByRole("checkbox"));
  const upload = (name: string) =>
    userEvent.upload(screen.getByLabelText("Your own picture", { selector: "input[type=file]" }), new File(["x"], name, { type: "image/png" }));

  await upload("first.png");
  await userEvent.type(await titleField(), "{Enter}");
  await click("Publish");
  expect(onPublish).not.toHaveBeenCalled();

  await upload("second.png");
  await act(async () => finish[1](new Blob(["second"])));
  await act(async () => finish[0](new Blob(["first"])));
  expect(await screen.findByRole("radio", { name: "Your own picture" })).toBeChecked();

  await upload("third.png");
  await userEvent.click(screen.getByRole("radio", { name: "Van by the sea" }));
  await act(async () => finish[2](new Blob(["third"])));
  expect(screen.getByRole("radio", { name: "Van by the sea" })).toBeChecked();

  await upload("fourth.png");
  await click("Cancel");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await click("Open");
  await click("Publish");
  expect(onPublish).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("radio", { name: "Street lights at dusk" }));
  await act(async () => finish[3](new Blob(["fourth"])));
  expect(screen.getByRole("radio", { name: "Street lights at dusk" })).toBeChecked();

  await userEvent.click(screen.getByRole("radio", { name: "Your own picture" }));
  await click("Publish");
  expect(onPublish).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ coverPicture: btoa("second") }));
});

it.each([
  ["is no picture", () => Promise.resolve(null)],
  ["can't be read", () => Promise.reject(new Error("unreadable"))],
  // What the browser gives back can't be turned into text.
  ["can't be converted", () => Promise.resolve({} as Blob)],
])("says when a file %s, keeps the cover and can still publish", async (_, shrink) => {
  vi.mocked(shrinkPicture).mockImplementation(shrink);
  render(<Editor />);
  await click("Open");
  await userEvent.upload(await screen.findByLabelText("Your own picture"), new File(["x"], "me.png", { type: "image/png" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t open “me.png”");
  expect(screen.getByRole("radio", { name: "Street lights at dusk" })).toBeChecked();
  await waitFor(() => expect(screen.getByRole("textbox", { name: /^Your name/ })).toHaveValue("Mara Voss"));
  await userEvent.click(screen.getByRole("checkbox"));
  await click("Publish");
  expect(onPublish).toHaveBeenCalledOnce();
});

it("opens the terms in the browser without publishing", async () => {
  render(<Editor />);
  await click("Open");
  await click("Terms");
  expect(window.composer.account.openPage).toHaveBeenCalledExactlyOnceWith("terms");
  expect(onPublish).not.toHaveBeenCalled();
});

it("keeps what they typed when publishing fails", async () => {
  onPublish.mockResolvedValue(false);
  render(<Editor />);
  await click("Open");
  await userEvent.clear(await titleField());
  await userEvent.type(await titleField(), "Night Drive");
  await userEvent.click(screen.getByRole("checkbox"));
  await click("Publish");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await click("Open");
  expect(await titleField()).toHaveValue("Night Drive");
});

it("explains why a song made with ElevenLabs can't go up", async () => {
  const [track] = DEMO_PROJECT.tracks;
  const project = {
    ...DEMO_PROJECT,
    tracks: [{ ...track, kind: "audio", clips: [{ generationMetadata: { provider: "elevenlabs" } }] }],
  } as unknown as Project;
  render(<Editor project={project} />);
  await click("Open");
  expect(await screen.findByText(/made with ElevenLabs/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Publish" })).toBeNull();
});

it("has nothing to publish while the song has no clips", async () => {
  render(<Editor project={{ ...DEMO_PROJECT, tracks: [] }} />);
  await click("Open");
  expect(await screen.findByText("There is nothing to publish yet")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Publish" })).toBeNull();
});

it("starts within the limits for a long name, and doesn't take spaces for a title", async () => {
  render(<Editor project={{ ...DEMO_PROJECT, name: "a".repeat(200) }} />);
  await click("Open");
  await userEvent.click(screen.getByRole("checkbox"));
  expect(await titleField()).toHaveValue("a".repeat(120));

  await waitFor(() => expect(screen.getByRole("textbox", { name: /^Your name/ })).toHaveValue("Mara Voss"));
  await userEvent.clear(await titleField());
  await userEvent.type(await titleField(), "   ");
  await click("Publish");
  expect(onPublish).not.toHaveBeenCalled();
});
