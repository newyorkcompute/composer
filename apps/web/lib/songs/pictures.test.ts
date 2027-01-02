import sharp from "sharp";
import { beforeEach, expect, test, vi } from "vitest";

import { callDatabase } from "../supabase/clients";
import { checkPicture } from "./picture-check";
import { PictureProblem, savePicture } from "./pictures";

const { upload } = vi.hoisted(() => ({ upload: vi.fn(async () => ({ error: null })) }));
vi.mock("../supabase/clients", () => ({
  callDatabase: vi.fn(),
  serverClient: () => ({ storage: { from: () => ({ upload }) } }),
}));
vi.mock("./picture-check", () => ({ checkPicture: vi.fn() }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(callDatabase).mockResolvedValue(true);
  vi.mocked(checkPicture).mockResolvedValue("fine");
});

const photo = async () =>
  new Blob([new Uint8Array(await sharp({ create: { width: 20, height: 20, channels: 3, background: "red" } }).png().toBuffer())]);

test("saves a picture as a JPEG", async () => {
  expect(await savePicture("ana", await photo(), "picture")).toMatch(/\.jpg$/);
  expect(upload).toHaveBeenCalledOnce();
});

test("doesn't open a picture once the day's turns are used up", async () => {
  vi.mocked(callDatabase).mockResolvedValue(false);
  const picture = await photo();
  const open = vi.spyOn(picture, "arrayBuffer");
  await expect(savePicture("ana", picture, "picture")).rejects.toThrow(/Try again tomorrow/);
  expect(open).not.toHaveBeenCalled();
  expect(checkPicture).not.toHaveBeenCalled();
});

test("counts a file that is no picture", async () => {
  await expect(savePicture("ana", new Blob(["text"]), "picture")).rejects.toThrow(PictureProblem);
  expect(callDatabase).toHaveBeenCalledOnce();
  expect(upload).not.toHaveBeenCalled();
});
