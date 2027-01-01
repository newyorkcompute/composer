import { beforeEach, expect, test, vi } from "vitest";

import { shouldWait } from "./comment-check";

type DecisionModel = Extract<
  ReturnType<NonNullable<Parameters<typeof shouldWait>[2]>>,
  { doDecide: unknown }
>;
type Answers = Awaited<ReturnType<DecisionModel["doDecide"]>>["answers"];

/** Stands in for the model at the AI Gateway. */
const answering = (answers: Answers) => () => decisionModel(async () => ({ answers, warnings: [] }));
const decisionModel = (doDecide: DecisionModel["doDecide"]): DecisionModel => ({
  specificationVersion: "v4",
  provider: "test",
  modelId: "test",
  supportedQuestionTypes: ["boolean"],
  doDecide,
});
const sure = (probability: number) => ({ type: "boolean", probability }) as const;

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

test("posts an ordinary comment", async () => {
  expect(await shouldWait("That bass!", "Easy Now", answering({ spam: sure(0.02), abuse: sure(0.01) }))).toBe(false);
});

test("holds back what is probably spam or abuse", async () => {
  expect(await shouldWait("Buy plays", "Easy Now", answering({ spam: sure(0.97), abuse: sure(0.01) }))).toBe(true);
  expect(await shouldWait("I’ll find you", "Easy Now", answering({ spam: sure(0.1), abuse: sure(0.5) }))).toBe(true);
});

test("holds a comment back when the model refuses to answer", async () => {
  expect(await shouldWait("…", "Easy Now", answering({ spam: sure(0.1), abuse: { type: "refusal" } }))).toBe(true);
});

test("holds a comment back when the model can't be reached", async () => {
  const unreachable = () => decisionModel(() => Promise.reject(new Error("no connection")));
  expect(await shouldWait("That bass!", "Easy Now", unreachable)).toBe(true);
});
