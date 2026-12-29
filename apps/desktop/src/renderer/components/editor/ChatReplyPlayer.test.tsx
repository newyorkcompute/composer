// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEMO_PROJECT } from "@composer/song";
import type { HeardPart } from "@/lib/audio/heard-project";

const engine = vi.hoisted(() => ({ stop: vi.fn() }));
const session = vi.hoisted(() => ({ heardPart: null as HeardPart | null, hearPart: vi.fn(), seek: vi.fn() }));
vi.mock("@/lib/audio/audio-engine", () => ({ audioEngine: engine }));
vi.mock("@/hooks/useArrangementSession", () => ({ useArrangementSession: () => ({ ...session }) }));
vi.mock("@/hooks/useProjectStore", () => ({ useProjectContent: () => ({ project: DEMO_PROJECT }) }));

import { ChatReplyPlayer } from "./ChatReplyPlayer";

const track = DEMO_PROJECT.tracks.find(({ clips }) => clips.length > 0)!;
const [clip] = track.clips;
const button = (name: string | RegExp) => screen.getByRole("button", { name });

describe("ChatReplyPlayer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    session.heardPart = null;
    session.hearPart.mockImplementation((part: HeardPart) => {
      session.heardPart = part;
    });
  });

  it("plays the part alone, and stops it", async () => {
    const user = userEvent.setup();
    render(<ChatReplyPlayer clipIds={[clip.id]} />);
    await user.click(button("Play alone"));
    expect(session.hearPart).toHaveBeenCalledWith({
      startBeat: clip.startBeat,
      endBeat: clip.startBeat + clip.durationBeats,
      aloneTrackIds: [track.id],
    });
    expect(button("Play")).toBeVisible();
    await user.click(button("Stop"));
    expect(engine.stop).toHaveBeenCalledOnce();
  });

  it("plays it with the song, and jumps to its bars", async () => {
    const user = userEvent.setup();
    render(<ChatReplyPlayer clipIds={[clip.id]} />);
    await user.click(button("Play"));
    expect(session.hearPart).toHaveBeenCalledWith(expect.objectContaining({ aloneTrackIds: null }));
    await user.click(button(/^Go to bar/));
    expect(session.seek).toHaveBeenCalledWith(clip.startBeat);
  });

  it("shows nothing once the part is gone from the song", () => {
    const { container } = render(<ChatReplyPlayer clipIds={["deleted"]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
