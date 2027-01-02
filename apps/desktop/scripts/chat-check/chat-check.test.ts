import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAI } from "@ai-sdk/openai";
import { afterAll, describe, expect, it, vi } from "vitest";

import { chatModelOptions } from "@composer/assistant/chat-model-options";
import { isPaidCall } from "@composer/desktop/shared/paid-calls";
import type { AudioClip, MidiClip, Project } from "@composer/song";
import { EMPTY_PROJECT } from "@composer/song/empty";
import { chatSuggestions } from "@/lib/agent/chat-suggestions";

import { Budget } from "./budget";
import { REQUESTS, type Outcome } from "./requests";
import { runChat, type ModelToCheck, type Report, type Step } from "./run-chat";
import { SONG } from "./song";

// Measuring plays the song, which takes a browser and real audio.
vi.mock("@/lib/agent/hear-mix", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  hearMixChange: async () => ({
    problem: "The change is in the song, but Composer could not measure it, so say what you set and not how it sounds.",
  }),
}));

const { OPENAI_API_KEY, ANTHROPIC_API_KEY, CHAT_CHECK_LIMIT = "3", CHAT_CHECK_MODELS } = process.env;

/** The defaults: GPT for people's own keys, and Claude on credits. */
const MODELS: ModelToCheck[] = [
  ...(OPENAI_API_KEY
    ? [{ id: "gpt-6.2-sol", model: createOpenAI({ apiKey: OPENAI_API_KEY })("gpt-6.2-sol"), options: chatModelOptions("openai", "medium") }]
    : []),
  ...(ANTHROPIC_API_KEY
    ? [{ id: "claude-opus-5-6", model: createAnthropic({ apiKey: ANTHROPIC_API_KEY })("claude-opus-5-6"), options: chatModelOptions("anthropic", "medium") }]
    : []),
].filter(({ id }) => !CHAT_CHECK_MODELS || CHAT_CHECK_MODELS.split(",").includes(id));

const songOf = (...names: string[]): Project => ({ ...SONG, tracks: SONG.tracks.filter(({ name }) => names.includes(name)) });

/** Every request that the app suggests in an empty chat, each with a song that it is for. */
const SUGGESTED = [
  ...new Map(
    [EMPTY_PROJECT, songOf("Drums", "Guitar", "Vocals", "Keys"), songOf("Bass", "Guitar")].flatMap((song) =>
      chatSuggestions(song, { canSing: true }).map(({ text }) => [text, { text, song }] as const),
    ),
  ).values(),
];

const clipsOf = ({ tracks }: Project) => tracks.flatMap<AudioClip | MidiClip>(({ clips }) => clips);

/** A question changes nothing. Of the rest, only the vocals' level can change without a clip. */
function checkSuggested(text: string, { before, song, calls }: Outcome) {
  if (text.endsWith("?")) return expect(song).toEqual(before);
  expect(song).not.toEqual(before);
  if (!/vocals/.test(text)) expect(clipsOf(song)).not.toEqual(clipsOf(before));
  const tempo = /(\d+) BPM/.exec(text)?.[1];
  if (tempo) {
    expect(song.tempo).toBe(Number(tempo));
    // The request leaves the key open, and a new song's C major is nobody's choice.
    expect(`${song.key} ${song.scale}`).not.toBe(`${before.key} ${before.scale}`);
  }
  const minorKey = /in ([A-G]) minor/.exec(text)?.[1];
  if (minorKey) expect(song).toMatchObject({ key: minorKey, scale: expect.stringMatching(/minor/i) });
  if (tempo || minorKey) {
    // The music service is told the song's tempo and key, so a change after it comes too late.
    const composed = calls.findIndex(({ name, input }) => isPaidCall(name, input));
    const after = composed < 0 ? [] : calls.slice(composed).map(({ name }) => name);
    expect(after.filter((name) => name === "setKey" || name === "setTempo")).toEqual([]);
  }
}

const budget = new Budget(Number(CHAT_CHECK_LIMIT));
const nameOf = (turns: readonly { text: string }[]) => turns.map(({ text }) => text).join(" / ");

describe("the checks themselves", () => {
  it.each(REQUESTS.filter(({ changesNothing }) => !changesNothing).map((request) => [nameOf(request.turns), request] as const))(
    "fails when nothing happens: %s",
    (_, { check }) => {
      expect(() => check({ before: SONG, song: SONG, calls: [] })).toThrow();
    },
  );
});

describe.each(MODELS)("$id", (model) => {
  const reports: string[] = [];
  const spentBefore = { usd: 0 };

  const describeStep = ({ turn, usage }: Step) =>
    `${turn + 1}: ${usage.inputTokens} in, ${usage.inputTokenDetails.cacheReadTokens ?? 0} of them cached`;

  const ask = async ({ turns, check }: Pick<(typeof REQUESTS)[number], "turns" | "check">, song?: Project) => {
    const report: Report = { steps: [], log: [] };
    try {
      check(await runChat(model, { turns }, budget, report, song));
    } finally {
      reports.push(`${report.log.join("\n")}\n  [turn ${report.steps.map(describeStep).join("; ")}]`);
    }
  };

  // The first one stores the instructions, which the others then read for less.
  const [first, ...others] = REQUESTS;
  it(nameOf(first!.turns), async () => {
    spentBefore.usd = budget.spentUsd;
    await ask(first!);
  });
  it.concurrent.each(others.map((request) => [nameOf(request.turns), request] as const))("%s", (_, request) => ask(request));

  it.concurrent.each(SUGGESTED)("suggested: $text", ({ text, song }) =>
    ask({ turns: [{ text }], check: (outcome) => checkSuggested(text, outcome) }, song),
  );

  afterAll(() => {
    process.stdout.write(`\n${model.id}\n${reports.join("\n\n")}\n\n${model.id} cost $${(budget.spentUsd - spentBefore.usd).toFixed(2)}\n`);
  });
});
