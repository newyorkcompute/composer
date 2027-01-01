import "server-only";
import { createGateway, experimental_decide as decide, type Experimental_DecisionModel as DecisionModel } from "ai";

/** A decision model: it answers with probabilities, and can't write anything. */
const MODEL_ID = "google/gemini-decision-2";
const TIMEOUT_MS = 5000;
/** From this probability on, the song's owner decides. */
const WAIT_FROM = 0.5;

const QUESTIONS = {
  spam: {
    type: "boolean",
    instructions: "Is this comment under a song on a music site spam?",
    criteria: {
      true: "It advertises something, asks people to visit a link or follow an account, offers plays, followers or money, tries to trick people, or is pasted text that has nothing to do with the song.",
      false: "It is a person's reaction, question, joke, praise or criticism. That can be short, rude about the song, full of slang or emoji, or in any language.",
    },
  },
  abuse: {
    type: "boolean",
    instructions: "Does this comment attack or threaten a person?",
    criteria: {
      true: "It has a threat, hate against a group of people, sexual harassment, or someone's private details.",
      false: "It may be harsh about the music or use swear words, but it doesn't attack a person.",
    },
  },
} as const;

/**
 * Whether a comment should wait for the song's owner. It also waits when the model can't be reached,
 * so that an outage lets no spam through and loses no comment.
 */
export async function shouldWait(
  comment: string,
  songTitle: string,
  model: () => DecisionModel = () => createGateway().decisionModel(MODEL_ID),
): Promise<boolean> {
  try {
    const { answers } = await decide({
      model: model(),
      state: { songTitle, comment },
      questions: QUESTIONS,
      maxRetries: 1,
      abortSignal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return answers.spam.probability >= WAIT_FROM || answers.abuse.probability >= WAIT_FROM;
  } catch (error) {
    console.error("A comment could not be checked for spam:", error);
    return true;
  }
}
