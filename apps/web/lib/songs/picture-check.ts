import "server-only";
import { createGateway, experimental_decide as decide, type Experimental_DecisionModel as DecisionModel } from "ai";

/** The model that also checks comments. It can look at pictures. */
const MODEL_ID = "google/gemini-decision-2";
const TIMEOUT_MS = 15_000;
const REFUSE_FROM = 0.5;

const QUESTIONS = {
  sexual: {
    type: "boolean",
    instructions: "Is this picture sexual?",
    criteria: {
      true: "It shows nudity, sexual acts, or someone posed in a sexual way, drawn pictures included. Anything that makes a child look sexual counts, however slightly.",
      false: "It shows none of that. Ordinary swimwear, stage clothes, bare arms, and art or a statue without a sexual focus are fine.",
    },
  },
  violent: {
    type: "boolean",
    instructions: "Is this picture shocking or violent?",
    criteria: {
      true: "It shows gore, a serious injury, a dead body, cruelty, self-harm, or a real attack on someone.",
      false: "It shows none of that. Dark, moody, scary or theatrical pictures are fine.",
    },
  },
  hateful: {
    type: "boolean",
    instructions: "Is this picture hateful?",
    criteria: {
      true: "It has a hate group's or terror group's symbol, or a picture or text that attacks people for who they are.",
      false: "It has none of that.",
    },
  },
} as const;

export type PictureVerdict = "fine" | "refused" | "unchecked";

/** Whether a picture may go on someone's page. Nothing goes up "unchecked", which is when the model can't be reached. */
export async function checkPicture(
  jpeg: Uint8Array,
  model: () => DecisionModel = () => createGateway().decisionModel(MODEL_ID),
): Promise<PictureVerdict> {
  try {
    const { answers } = await decide({
      model: model(),
      state: [
        { type: "text", text: "Someone wants to put this picture on their public page on a music site." },
        { type: "file", mediaType: "image/jpeg", data: jpeg },
      ],
      questions: QUESTIONS,
      maxRetries: 1,
      abortSignal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const isRefused = Object.values(answers).some(({ probability }) => probability >= REFUSE_FROM);
    return isRefused ? "refused" : "fine";
  } catch (error) {
    console.error("A picture could not be checked:", error);
    return "unchecked";
  }
}
