import { downloadForNewUsers } from "@/lib/mac-download";

const WHILE_CLOSED = {
  question: "When can I use it?",
  answer: "Soon. Join the waitlist and we’ll email you when you can try it.",
};

const QUESTIONS = [
  {
    question: "What happens when I run out of credits?",
    answer:
      "The AI pauses until your next month starts, or you can add 400 credits for $10. You can keep editing, and we never charge you without asking.",
  },
  {
    question: "Can I use my own API keys?",
    answer:
      "Yes, in the free app. You then pay Google, OpenAI, Anthropic or ElevenLabs directly.",
  },
  {
    question: "What if I cancel?",
    answer:
      "Your songs stay on your Mac, and the editor stays free. You keep Plus or Pro until the month ends.",
  },
  {
    question: "Does it run on Windows?",
    answer: "Not yet. Composer needs a Mac with an Apple chip, M1 or later.",
  },
];

export async function Questions() {
  const questions = (await downloadForNewUsers()) ? QUESTIONS : [WHILE_CLOSED, ...QUESTIONS];
  return (
    <div>
      {questions.map(({ question, answer }) => (
        <details key={question} className="group border-b border-(--color-border) motion-safe:details-content:-translate-y-1 details-content:opacity-0 details-content:transition-[opacity,translate] details-content:duration-200 open:details-content:translate-y-0 open:details-content:opacity-100">
          <summary className="flex min-h-14 cursor-pointer py-3 list-none items-center justify-between gap-4 text-[1.0625rem] font-medium transition-colors hover:text-muted-foreground [&::-webkit-details-marker]:hidden">
            {question}
            <svg
              aria-hidden
              viewBox="0 0 16 16"
              className="size-4 shrink-0 fill-none stroke-muted-foreground stroke-[1.75] transition-transform duration-200 group-open:rotate-180"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M4 6l4 4 4-4" />
            </svg>
          </summary>
          <p className="max-w-[62ch] pr-8 pb-5 text-muted-foreground">{answer}</p>
        </details>
      ))}
    </div>
  );
}
