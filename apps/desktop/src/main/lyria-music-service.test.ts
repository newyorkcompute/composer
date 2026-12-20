import { describe, expect, it, vi } from "vitest";

import {
  buildLyriaPrompt,
  generateLyriaMusic,
  parseLyriaInteraction,
  selectLyriaModel,
} from "./lyria-music-service";

describe("lyria-music-service", () => {
  it("selects the clip model for Composer prompt-path durations", () => {
    expect(selectLyriaModel(30_000)).toBe("lyria-3-clip-preview");
    expect(selectLyriaModel(45_000)).toBe("lyria-4");
  });

  it("builds an instrumental prompt with a duration hint", () => {
    expect(
      buildLyriaPrompt({
        prompt: "Warm analog pads",
        musicLengthMs: 30_000,
      }),
    ).toContain("Instrumental only, no vocals.");
  });

  it("parses audio from interaction steps", () => {
    const audio = Buffer.from("abc").toString("base64");
    const parsed = parseLyriaInteraction({
      id: "interaction-1",
      steps: [
        {
          type: "model_output",
          content: [
            { type: "text", text: "Verse" },
            { type: "audio", data: audio, mime_type: "audio/mpeg" },
          ],
        },
      ],
    });
    expect(parsed.interactionId).toBe("interaction-1");
    expect(Buffer.from(parsed.audio).toString()).toBe("abc");
    expect(parsed.lyrics).toBe("Verse");
  });

  it("posts to the v1beta interactions endpoint", async () => {
    const audio = Buffer.from("xyz").toString("base64");
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        id: "interaction-2",
        output_audio: { data: audio, mime_type: "audio/mpeg" },
      }),
    });

    const result = await generateLyriaMusic(
      {
        requestId: "00000000-0000-4000-8000-000000000001",
        prompt: "Night drive",
        musicLengthMs: 30_000,
        generationMode: "prompt",
      },
      { apiKey: "gem-test", fetch: fetchImpl as unknown as typeof fetch },
    );

    expect(fetchImpl).toHaveBeenCalledOnce();
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("/v1beta/interactions");
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe(
      "gem-test",
    );
    expect(JSON.parse(String(init.body)).model).toBe("lyria-3-clip-preview");
    expect(result.metadata.provider).toBe("lyria");
    expect(result.metadata.providerSongId).toBe("interaction-2");
  });

  it("uses lyria-4 and previous_interaction_id for chained edits", async () => {
    const audio = Buffer.from("edit").toString("base64");
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        id: "interaction-3",
        output_audio: { data: audio, mime_type: "audio/mpeg" },
      }),
    });

    const result = await generateLyriaMusic(
      {
        requestId: "00000000-0000-4000-8000-000000000002",
        prompt: "Replace the chorus",
        musicLengthMs: 12_000,
        forceInstrumental: false,
        previousInteractionId: "interaction-2",
        generationMode: "inpaint",
        model: "lyria-4",
      },
      { apiKey: "gem-test", fetch: fetchImpl as unknown as typeof fetch },
    );

    const body = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    expect(body.model).toBe("lyria-4");
    expect(body.previous_interaction_id).toBe("interaction-2");
    expect(body.input).not.toContain("Create a 12-second track.");
    expect(result.metadata.sourceProviderSongId).toBe("interaction-2");
  });
});
