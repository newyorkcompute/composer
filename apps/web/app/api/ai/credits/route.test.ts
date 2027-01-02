import { beforeEach, expect, test, vi } from "vitest";

import { creditBalance } from "@/lib/ai/metering";
import { profileOf } from "@/lib/songs/profiles";

import { GET } from "./route";

vi.mock("@/lib/ai/elevenlabs-song", () => ({ creditsPayElevenLabs: () => false }));
vi.mock("@/lib/ai/metering", () => ({ requireAccountId: async () => "mara", creditBalance: vi.fn() }));
vi.mock("@/lib/songs/profiles");

const BALANCE = { totalMicros: 50_000, trialMicros: 50_000, planMicros: 0, topUpMicros: 0, planEndsAt: null };
const ask = async () => (await GET(new Request("https://composer.test/api/ai/credits"))).json();

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(creditBalance).mockResolvedValue(BALANCE);
  vi.stubEnv("SONGS", "on");
  vi.stubEnv("SONG_PUBLISHERS", "everyone");
  vi.stubEnv("SUPABASE_URL", "https://project.supabase.test");
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "publishable");
  vi.stubEnv("SUPABASE_SECRET_KEY", "secret");
});

test("says whose name their songs carry, once they have a profile", async () => {
  vi.mocked(profileOf).mockResolvedValueOnce({ handle: "mara", name: "Mara Voss", picture: null });
  expect(await ask()).toEqual({ ...BALANCE, elevenLabs: false, songs: true, profileName: "Mara Voss" });
  vi.mocked(profileOf).mockResolvedValueOnce(null);
  expect(await ask()).not.toHaveProperty("profileName");
});

test("still says the balance when the profile can't be read", async () => {
  vi.spyOn(console, "error").mockReturnValue();
  vi.mocked(profileOf).mockRejectedValue(new Error("no connection"));
  expect(await ask()).toEqual({ ...BALANCE, elevenLabs: false, songs: true });
});

test("doesn't look for a profile while they can't publish", async () => {
  vi.stubEnv("SONG_PUBLISHERS", "");
  expect(await ask()).toMatchObject({ songs: false });
  expect(profileOf).not.toHaveBeenCalled();
});
