// @vitest-environment jsdom
import "../../../test/setup-react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_AUDIO_CLIP_FIELDS, type AudioClip } from "@composer/song";
import type { SampleProfile } from "@composer/song/sample-profile";
import { SampleProfileSection } from "./SampleProfileSection";

const { useSampleProfile } = vi.hoisted(() => ({ useSampleProfile: vi.fn() }));
vi.mock("@/hooks/useSampleProfile", () => ({ useSampleProfile }));

const clip: AudioClip = {
  id: "clip",
  trackId: "track",
  name: "Loop",
  assetPath: "assets/loop.wav",
  startBeat: 0,
  durationBeats: 8,
  locked: false,
  ...DEFAULT_AUDIO_CLIP_FIELDS,
};

const profile: SampleProfile = {
  assetPath: clip.assetPath,
  startSeconds: 0,
  endSeconds: 4,
  fileSeconds: 4,
  tempo: { bpm: 120, confidence: 0.86 },
  key: { root: "C", scale: "major", confidence: 1, byHand: true },
  chords: [
    { root: "C", quality: "major", startSeconds: 0, endSeconds: 1, confidence: 0.9 },
    { root: "A", quality: "minor", startSeconds: 1, endSeconds: 4, confidence: 0.6 },
  ],
  bass: [{ pitch: 36, startSeconds: 0, endSeconds: 1 }],
  drums: [0, 2].map((seconds) => ({ drum: "kick" as const, seconds })),
};

describe("SampleProfileSection", () => {
  const listen = vi.fn();
  const correct = vi.fn();
  const show = (state: Partial<ReturnType<typeof import("@/hooks/useSampleProfile").useSampleProfile>>) => {
    useSampleProfile.mockReturnValue({ isListening: false, problem: null, listen, correct, ...state });
    render(<SampleProfileSection clip={clip} tempoBpm={120} beatsPerBar={4} />);
  };

  beforeEach(() => vi.clearAllMocks());
  afterEach(cleanup);

  it("offers to listen, and says that it is free", () => {
    show({});
    expect(screen.getByText(/nothing is uploaded/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Understand this sample" }));
    expect(listen).toHaveBeenCalledOnce();
  });

  it("shows what it heard, how sure it is, and what the user set", () => {
    show({ profile });
    expect(screen.getByText("86% sure")).toBeInTheDocument();
    expect(screen.getByText("Set by you")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Chord in bar 1" })).toHaveTextContent("C");
    expect(screen.getByRole("combobox", { name: "Chord in bar 1, beat 3" })).toHaveTextContent("Am");
    expect(screen.getByText("C2")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Kick on sixteenths 1" })).toBeInTheDocument();
    expect(screen.getByText("Bars 1–2")).toBeInTheDocument();
  });

  it("corrects a tempo, and puts back one that makes no sense", () => {
    show({ profile });
    const tempo = screen.getByRole("spinbutton", { name: "Sample tempo in BPM" });
    fireEvent.change(tempo, { target: { value: "5" } });
    fireEvent.blur(tempo);
    expect(correct).not.toHaveBeenCalled();
    expect(tempo).toHaveValue(120);
    fireEvent.change(tempo, { target: { value: "60" } });
    fireEvent.blur(tempo);
    expect(correct).toHaveBeenCalledExactlyOnceWith({ type: "tempo", bpm: 60 });
  });

  it("corrects a chord up to the next change", async () => {
    show({ profile });
    fireEvent.click(screen.getByRole("combobox", { name: "Chord in bar 1" }));
    fireEvent.click(await screen.findByRole("option", { name: "D#m" }));
    expect(correct).toHaveBeenCalledExactlyOnceWith({
      type: "chord",
      startBeat: 0,
      endBeat: 2,
      chord: { root: "D#", quality: "minor" },
    });
  });

  it("says why the bass and drums are missing", () => {
    const { bass: _bass, drums: _drums, ...harmony } = profile;
    show({ profile: harmony, problem: "Stopped before the bass and drums." });
    expect(screen.getByRole("alert")).toHaveTextContent("Stopped before");
    expect(screen.getByText(/Listen again to find them/)).toBeInTheDocument();
  });
});
