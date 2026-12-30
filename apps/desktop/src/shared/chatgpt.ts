/** Where people see what a ChatGPT plan has left, and limit what Composer may use. */
export const CHATGPT_USAGE_PAGE = "https://chatgpt.com/settings/usage";

export type ChatGptStatus = {
  /** Whether this build lets people sign in with ChatGPT. */
  isAvailable: boolean;
  /** Null when signed out. */
  email: string | null;
  /** Who signed in last. Null if nobody has, or while they are signed in. */
  previousEmail: string | null;
};
