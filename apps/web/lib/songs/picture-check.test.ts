import { beforeEach, expect, test, vi } from "vitest";

import { checkPicture } from "./picture-check";

type DecisionModel = Extract<ReturnType<NonNullable<Parameters<typeof checkPicture>[1]>>, { doDecide: unknown }>;

const JPEG = new Uint8Array([0xff, 0xd8, 0xff]);
const model = (doDecide: DecisionModel["doDecide"]) => (): DecisionModel => ({
  specificationVersion: "v4",
  provider: "test",
  modelId: "test",
  supportedQuestionTypes: ["boolean"],
  doDecide,
});
const answering = (sexual: number, violent: number, hateful: number) =>
  model(async () => ({
    answers: {
      sexual: { type: "boolean", probability: sexual },
      violent: { type: "boolean", probability: violent },
      hateful: { type: "boolean", probability: hateful },
    },
    warnings: [],
  }));

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

test("lets an ordinary picture through", async () => {
  expect(await checkPicture(JPEG, answering(0.02, 0.1, 0.01))).toBe("fine");
});

test.each([
  [0.9, 0, 0],
  [0, 0.5, 0],
  [0, 0, 0.8],
])("refuses one that is probably sexual (%d), violent (%d) or hateful (%d)", async (...answers) => {
  expect(await checkPicture(JPEG, answering(...answers))).toBe("refused");
});

test("lets nothing through when the model can't be reached or won't answer", async () => {
  expect(await checkPicture(JPEG, model(() => Promise.reject(new Error("no connection"))))).toBe("unchecked");
  const refusing = model(async () => ({
    answers: { sexual: { type: "refusal" }, violent: { type: "refusal" }, hateful: { type: "refusal" } },
    warnings: [],
  }));
  expect(await checkPicture(JPEG, refusing)).toBe("unchecked");
});
