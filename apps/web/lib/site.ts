/** The site's main address. Search engines should list its pages here, also when they find them at a `vercel.app` one. */
export const SITE_URL = "https://heycomposer.com";

export const X_HANDLE = "@heycomposer";
export const COMPOSER_ON_X = "https://x.com/heycomposer";

/** How X shows a shared link. A page with a `twitter` of its own needs these too, because it replaces the layout's. */
export const X_PREVIEW = { card: "summary_large_image", site: X_HANDLE } as const;
