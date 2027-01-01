/** The pages of Composer's website that the app opens in the browser: credits and plan, and the terms of use. */
export const WEBSITE_PAGES = ["account", "terms"] as const;
export type WebsitePage = (typeof WEBSITE_PAGES)[number];

/** Where Composer's website sends people back to, after they signed in there. */
export const SIGN_IN_LINK = "composer://auth/callback";

export type ComposerAccountStatus = {
  /** False in a build without a server. Nothing about accounts shows there. */
  isAvailable: boolean;
  /** Null when signed out. */
  email: string | null;
  /** Missing when their account has none. */
  name?: string;
};
