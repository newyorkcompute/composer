import { z } from "zod";

/** PostHog has the same list in the survey "Composer app feedback". */
export const FEEDBACK_TOPICS = ["A problem", "An idea", "Something else"] as const;
export type FeedbackTopic = (typeof FEEDBACK_TOPICS)[number];

export const FEEDBACK_MAX_LENGTH = 5000;

export const feedbackEmailSchema = z.email().max(254);

export const feedbackSchema = z
  .object({
    /** Stays the same when sending is tried again, so that PostHog keeps one answer. */
    id: z.uuid(),
    topic: z.enum(FEEDBACK_TOPICS).optional(),
    message: z.string().trim().min(1).max(FEEDBACK_MAX_LENGTH),
    email: feedbackEmailSchema.optional(),
  })
  .strict();
export type Feedback = z.infer<typeof feedbackSchema>;
