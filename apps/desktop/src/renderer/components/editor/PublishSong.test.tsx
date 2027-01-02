// @vitest-environment jsdom
import "../../../test/setup-react";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import type { Project } from "@composer/song";
import { DEMO_PROJECT } from "@composer/song/demo";
import { mockComposerApi } from "../../../test/composer-api";
import { shrinkPicture } from "@composer/ui/lib/shrink-picture";
import { Toolbar } from "@ui-sdk/react/toolbar";
import type { ExportProgress, PublishResult } from "@/hooks/useProjectExport";
import type { ComposerAccountStatus } from "../../../shared/composer-account";
import type { CreditsStatus } from "../../../shared/credits";
import { PublishSong } from "./PublishSong";

vi.mock("@composer/ui/lib/shrink-picture");

const LINK = "https://composer.test/songs/abc";
const PUBLISHED: PublishResult = { url: LINK, note: null };
const onPublish = vi.fn();
const onNotice = vi.fn();
const onCancel = vi.fn();

function Editor({ project = DEMO_PROJECT, progress = null }: { project?: Project; progress?: ExportProgress | null }) {
  return (
    <Toolbar aria-label="Transport">
      <PublishSong
        project={project}
        disabled={false}
        progress={progress}
        onCancel={onCancel}
        onPublish={onPublish}
        onNotice={onNotice}
      />
    </Toolbar>
  );
}

const click = async (name: string | RegExp) => userEvent.click(await screen.findByRole("button", { name }));
const openWindow = () => click(/^Publish(ed)?$/);
/** The button in the window, not the one in the top bar. */
const publishButton = () => within(screen.getByRole("dialog")).queryByRole("button", { name: "Publish" });
const publish = async () => userEvent.click(publishButton()!);
const titleField = () => screen.findByRole("textbox", { name: "Title" });

const SIGNED_IN = { isAvailable: true, email: "mara@example.com", name: "Mara Voss" };
const getStatus = vi.fn();

beforeEach(() => {
  onPublish.mockReset().mockResolvedValue(PUBLISHED);
  onNotice.mockReset();
  getStatus.mockReset().mockResolvedValue(SIGNED_IN);
  window.composer = mockComposerApi({ account: { getStatus } });
});

it("publishes with the song's name and theirs", async () => {
  render(<Editor />);
  await openWindow();
  await waitFor(() => expect(screen.getByRole("textbox", { name: /^Your name/ })).toHaveValue("Mara Voss"));
  await userEvent.click(screen.getByRole("radio", { name: "Van by the sea" }));
  await userEvent.click(screen.getByRole("radio", { name: "Only people with the link" }));
  await click(/^Genre, story and lyrics/);
  await userEvent.type(screen.getByRole("textbox", { name: "Genre" }), "House");
  await publish();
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

it("says whose page it goes on instead of asking, also after a new name there", async () => {
  const status = { payment: "credits", credits: 5, songs: true, profileName: "Mara" } as const;
  let change: (status: CreditsStatus) => void = () => {};
  vi.mocked(window.composer.credits.get).mockResolvedValue(status);
  vi.mocked(window.composer.credits.onChange).mockImplementation((listener) => {
    change = listener;
    return () => {};
  });
  render(<Editor />);
  await openWindow();
  expect(await screen.findByText("Mara")).toBeInTheDocument();
  expect(screen.queryByRole("textbox", { name: /^Your name/ })).toBeNull();

  // Once for the button, and again for the window.
  expect(window.composer.credits.get).toHaveBeenCalledTimes(2);
  act(() => change({ ...status, profileName: "Mara V" }));
  await publish();
  expect(onPublish).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ artistName: "Mara V" }));
});

it("publishes with their own picture, unless they go back to one of ours", async () => {
  vi.mocked(shrinkPicture).mockResolvedValue(new Blob(["small"]));
  onPublish.mockResolvedValue({ problem: "Couldn’t publish the song." });
  render(<Editor />);
  await openWindow();
  await waitFor(() => expect(screen.getByRole("textbox", { name: /^Your name/ })).toHaveValue("Mara Voss"));
  await userEvent.upload(screen.getByLabelText("Your own picture"), new File(["x"], "me.png", { type: "image/png" }));
  expect(await screen.findByRole("radio", { name: "Your own picture" })).toBeChecked();
  await publish();
  expect(onPublish).toHaveBeenLastCalledWith(expect.objectContaining({ coverPicture: btoa("small") }));

  await userEvent.click(await screen.findByRole("radio", { name: "Van by the sea" }));
  await publish();
  expect(onPublish).toHaveBeenLastCalledWith(expect.objectContaining({ cover: "only-loud", coverPicture: undefined }));
});

it("waits for a picture that is still being read, unless they pick another cover", async () => {
  const finish: ((picture: Blob) => void)[] = [];
  vi.mocked(shrinkPicture).mockImplementation(() => new Promise((resolve) => finish.push(resolve)));
  render(<Editor />);
  await openWindow();
  await waitFor(() => expect(screen.getByRole("textbox", { name: /^Your name/ })).toHaveValue("Mara Voss"));
  const upload = (name: string) =>
    userEvent.upload(screen.getByLabelText("Your own picture", { selector: "input[type=file]" }), new File(["x"], name, { type: "image/png" }));

  await upload("first.png");
  await userEvent.type(await titleField(), "{Enter}");
  await publish();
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
  await openWindow();
  await publish();
  expect(onPublish).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("radio", { name: "Street lights at dusk" }));
  await act(async () => finish[3](new Blob(["fourth"])));
  expect(screen.getByRole("radio", { name: "Street lights at dusk" })).toBeChecked();

  await userEvent.click(screen.getByRole("radio", { name: "Your own picture" }));
  await publish();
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
  await openWindow();
  await userEvent.upload(await screen.findByLabelText("Your own picture"), new File(["x"], "me.png", { type: "image/png" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t open “me.png”");
  expect(screen.getByRole("radio", { name: "Street lights at dusk" })).toBeChecked();
  await waitFor(() => expect(screen.getByRole("textbox", { name: /^Your name/ })).toHaveValue("Mara Voss"));
  await publish();
  expect(onPublish).toHaveBeenCalledOnce();
});

it("opens the terms in the browser without publishing", async () => {
  render(<Editor />);
  await openWindow();
  await click("Terms");
  expect(window.composer.account.openPage).toHaveBeenCalledExactlyOnceWith("terms");
  expect(onPublish).not.toHaveBeenCalled();
});

it("says why publishing failed and keeps what they typed", async () => {
  onPublish.mockResolvedValue({ problem: "Couldn’t publish the song. Try again." });
  render(<Editor />);
  await openWindow();
  await userEvent.clear(await titleField());
  await userEvent.type(await titleField(), "Night Drive");
  await publish();
  expect(await screen.findByRole("alert")).toHaveTextContent("Try again.");
  expect(await titleField()).toHaveValue("Night Drive");
  expect(onNotice).not.toHaveBeenCalled();
});

it("ends on the link, and publishes again as a new page only when they come back", async () => {
  const user = userEvent.setup();
  const writeText = vi.spyOn(navigator.clipboard, "writeText");
  render(<Editor />);
  await openWindow();
  await titleField();
  await publish();
  await user.click(await screen.findByRole("button", { name: "Copy link" }));
  expect(writeText).toHaveBeenCalledExactlyOnceWith(LINK);
  expect(await screen.findByRole("button", { name: "Copied" })).toBeInTheDocument();
  await click("Post on X");
  expect(window.composer.songs.open).toHaveBeenCalledExactlyOnceWith({ url: LINK, title: DEMO_PROJECT.name, place: "x" });
  expect(screen.queryByRole("button", { name: "Publish it again" })).toBeNull();

  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await openWindow();
  await click("Publish it again");
  expect(await titleField()).toHaveValue(DEMO_PROJECT.name);
  await publish();
  await waitFor(() => expect(onPublish).toHaveBeenCalledTimes(2));
});

it("offers the link in a notice when they closed the window during the upload", async () => {
  let finish = (_: PublishResult) => {};
  onPublish.mockReturnValue(new Promise<PublishResult>((resolve) => (finish = resolve)));
  render(<Editor progress={{ phase: "publishing" }} />);
  await openWindow();
  await titleField();
  await publish();
  expect(await screen.findByRole("progressbar", { name: "Uploading…" })).toBeInTheDocument();
  await userEvent.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await act(async () => finish(PUBLISHED));
  expect(onNotice).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ kind: "success", action: expect.objectContaining({ label: "Copy link" }) }),
  );
  expect(screen.getByRole("button", { name: "Published" })).toBeInTheDocument();
});

it("asks people who are signed out to sign in, then goes on to the form", async () => {
  let change: (status: ComposerAccountStatus) => void = () => {};
  getStatus.mockResolvedValue({ isAvailable: true, email: null });
  vi.mocked(window.composer.account.onChange).mockImplementation((listener) => {
    change = listener;
    return () => {};
  });
  render(<Editor />);
  await openWindow();
  await click("Continue with Google");
  expect(window.composer.account.signIn).toHaveBeenCalledOnce();
  act(() => change(SIGNED_IN));
  expect(await screen.findByRole("textbox", { name: "Your name" })).toHaveValue("Mara Voss");
});

it("isn't there without a server, or for people who may not publish", async () => {
  getStatus.mockResolvedValue({ isAvailable: false, email: null });
  const { unmount } = render(<Editor />);
  await act(async () => {});
  expect(screen.queryByRole("button")).toBeNull();
  unmount();

  getStatus.mockResolvedValue(SIGNED_IN);
  vi.mocked(window.composer.credits.get).mockResolvedValue({ payment: "credits", credits: 5, songs: false });
  render(<Editor />);
  await act(async () => {});
  expect(screen.queryByRole("button")).toBeNull();
});

it("explains why a song made with ElevenLabs can't go up", async () => {
  const [track] = DEMO_PROJECT.tracks;
  const project = {
    ...DEMO_PROJECT,
    tracks: [{ ...track, kind: "audio", clips: [{ generationMetadata: { provider: "elevenlabs" } }] }],
  } as unknown as Project;
  render(<Editor project={project} />);
  await openWindow();
  expect(await screen.findByText(/made with ElevenLabs/)).toBeInTheDocument();
  expect(publishButton()).toBeNull();
});

it("has nothing to publish while the song has no clips", async () => {
  render(<Editor project={{ ...DEMO_PROJECT, tracks: [] }} />);
  await openWindow();
  expect(await screen.findByText("There is nothing to publish yet")).toBeInTheDocument();
  expect(publishButton()).toBeNull();
});

it("starts within the limits for a long name, and doesn't take spaces for a title", async () => {
  render(<Editor project={{ ...DEMO_PROJECT, name: "a".repeat(200) }} />);
  await openWindow();
  expect(await titleField()).toHaveValue("a".repeat(120));

  await waitFor(() => expect(screen.getByRole("textbox", { name: /^Your name/ })).toHaveValue("Mara Voss"));
  await userEvent.clear(await titleField());
  await userEvent.type(await titleField(), "   ");
  await publish();
  expect(onPublish).not.toHaveBeenCalled();
});
