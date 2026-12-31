import { PLANS as SOLD, TOP_UP, TRIAL_CREDITS } from "./stripe/catalog";

export type PlanId = "free" | "plus" | "pro";

export type Plan = {
  id: PlanId;
  name: string;
  /** In dollars a month. */
  price: number;
  /** Free credits come once, the others every month. One credit is one cent of what the AI costs us. */
  credits: number;
  features: string[];
};

export const FREE_FEATURES = [
  "The full editor, effects and instruments",
  "Split songs into stems on your Mac",
  "AI with your own API keys",
];

export const PLANS: Plan[] = [
  {
    id: "free",
    name: "Free",
    price: 0,
    credits: TRIAL_CREDITS,
    features: FREE_FEATURES,
  },
  {
    id: "plus",
    name: "Plus",
    price: SOLD.plus.dollars,
    credits: SOLD.plus.credits,
    features: [
      "Lyria for music, no API keys",
      "GPT, Claude and Gemini for chat",
      `${TOP_UP.credits} extra credits for $${TOP_UP.dollars}, any time`,
    ],
  },
  {
    id: "pro",
    name: "Pro",
    price: SOLD.pro.dollars,
    credits: SOLD.pro.credits,
    features: ["Everything in Plus", "Three times the credits", "25% more credits for each dollar"],
  },
];

const CREDITS_PER_MUSIC_REQUEST = 10;
/** With GPT-6.2 Sol. An estimate from a simulated session, to check in the private test. */
const CREDITS_PER_CHAT_MESSAGE = 2.3;

/** What some credits pay for when `musicPercent` of them go to music and the rest to chat. */
export function estimateUse(credits: number, musicPercent: number) {
  const forMusic = (credits * musicPercent) / 100;
  const messages = (credits - forMusic) / CREDITS_PER_CHAT_MESSAGE;
  return {
    musicRequests: Math.floor(forMusic / CREDITS_PER_MUSIC_REQUEST),
    // To the nearest ten, because it is only an estimate.
    chatMessages: Math.round(messages / 10) * 10,
  };
}
