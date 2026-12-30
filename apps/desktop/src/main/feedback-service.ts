import type { Feedback } from "../shared/feedback";
import type { PostHog } from "./posthog";

/** The survey "Composer app feedback" in PostHog. Answers with other ids don't show up there. */
const SURVEY_ID = "01a2c710-5c80-0000-8ac0-5f57b4fc4377";
const QUESTIONS = {
  topic: { id: "fc74c24f-ffb7-41a3-89a6-d5f89496a04a", question: "What is it about?" },
  message: { id: "4bf4f3fb-8c6f-47ee-abc8-ef621a5c7efb", question: "Your feedback" },
  email: { id: "93448e03-12be-4383-a521-e5bfbd9f7533", question: "Email, if you’d like a reply" },
} as const;

/** Sends what someone wrote under "Send feedback", as the answer to a survey in PostHog. */
export class FeedbackService {
  private readonly postHog: PostHog;

  constructor(postHog: PostHog) {
    this.postHog = postHog;
  }

  send({ id, topic, message, email }: Feedback): Promise<void> {
    return this.postHog.capture("survey sent", id, {
      $survey_id: SURVEY_ID,
      $survey_submission_id: id,
      $survey_completed: true,
      $survey_questions: Object.values(QUESTIONS),
      [`$survey_response_${QUESTIONS.topic.id}`]: topic,
      [`$survey_response_${QUESTIONS.message.id}`]: message,
      [`$survey_response_${QUESTIONS.email.id}`]: email,
    });
  }
}
