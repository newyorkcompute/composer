import { toDollars, type FreeOffer } from "@/lib/free-offer";
import { downloadForNewUsers } from "@/lib/mac-download";
import { estimateUse } from "@/lib/plans";
import { TRIAL_CREDITS } from "@/lib/stripe/catalog";

const WHILE_CLOSED = {
  question: "When can I use it?",
  answer: "Soon. Join the waitlist and we’ll email you when you can try it.",
};

const OWN_KEYS = {
  question: "Can I use my own API keys?",
  answer: "Yes, in the free app. You then pay Google, OpenAI, Anthropic or ElevenLabs directly.",
};

const WINDOWS = {
  question: "Does it run on Windows or Linux?",
  answer: "Not yet, but both are on the roadmap. For now, Composer needs a Mac with an Apple chip, M1 or later.",
};

const ABOUT_PLANS = [
  {
    question: "What happens when I run out of credits?",
    answer:
      "The AI pauses until your next month starts, or you can add 400 credits for $10. You can keep editing, and we never charge you without asking.",
  },
  OWN_KEYS,
  {
    question: "What if I cancel?",
    answer:
      "Your songs stay on your Mac, and the editor stays free. You keep Plus or Pro until the month ends.",
  },
];

function aboutFreeCredits({ credits, places }: FreeOffer) {
  const amount = credits.toLocaleString("en-US");
  const songs = estimateUse(credits, 100).musicRequests;
  const messages = estimateUse(credits, 0).chatMessages;
  return [
    ...(places === null
      ? []
      : [
          {
            question: `Who gets the ${toDollars(credits)}?`,
            answer: `The first ${places} people who sign in to Composer, one for each internet connection. If someone on your Wi-Fi already has it, you get ${TRIAL_CREDITS} credits. Throwaway email addresses get none.`,
          },
        ]),
    {
      question: `What do ${amount} credits buy?`,
      answer: `About ${songs} songs or edits with Lyria 4, or about ${messages} chat messages with Claude Opus 5.6. Smaller chat models use fewer credits.`,
    },
    {
      question: "What happens when I run out of credits?",
      answer:
        "You can keep editing, and use AI with your own API keys. We don’t sell more credits yet.",
    },
    {
      question: "Can free credits pause?",
      answer: `Yes. ${places === null ? "" : "You can use up to 500 a day. "}Everyone’s free credits also share a daily and a monthly limit. When you or we reach one, they pause until the next day or month. You don’t lose yours, and your own API keys still work.`,
    },
    OWN_KEYS,
  ];
}

/** Pass what new people get for free while no plans are on sale, and null once they are. */
export async function Questions({ offer }: { offer: FreeOffer | null }) {
  const questions = [
    ...((await downloadForNewUsers()) ? [] : [WHILE_CLOSED]),
    ...(offer ? aboutFreeCredits(offer) : ABOUT_PLANS),
    WINDOWS,
  ];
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
