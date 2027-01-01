/** What the database takes as the address of someone's page. */
const HANDLE = /^[a-z0-9]([a-z0-9-]{0,28}[a-z0-9])?$/;
export const isHandle = (text: string) => HANDLE.test(text);

/** Someone's page is at the top of the site, where our own pages are too. */
export const personPath = <Handle extends string>(handle: Handle) => `/${handle}` as const;

/**
 * Names that nobody gets for their page: the pages we have, ones we may want later, and ones that would look like us.
 * Before you add a page at the top of the site, add its name here and check that no profile in the live database has it.
 */
export const RESERVED_HANDLES: ReadonlySet<string> = new Set([
  // What exists. A test compares these with the folders.
  ...["account", "api", "auth", "blog", "download-click", "error-report", "following", "oauth", "people"],
  ...["pricing", "privacy", "profile", "sign-in", "songs", "terms", "visit"],
  // What may come.
  ...["about", "albums", "app", "artists", "assets", "careers", "changelog", "charts", "community", "contact", "credits"],
  ...["dashboard", "discover", "docs", "download", "downloads", "effects", "embed", "explore", "faq", "features"],
  ...["feed", "followers", "help", "home", "install", "invite", "jobs", "join", "kits", "learn", "legal", "library"],
  ...["linux", "login", "logout", "mac", "marketplace", "me", "music", "new", "news", "notifications", "pages"],
  ...["playlists", "plugins", "popular", "presets", "press", "pro", "profiles", "projects", "radio", "releases"],
  ...["remixes", "roadmap", "samples", "search", "security", "settings", "share", "shop", "sign-out", "sign-up"],
  ...["signin", "signout", "signup", "song", "static", "status", "store", "studio", "tags", "team", "trending"],
  ...["tutorials", "updates", "upload", "user", "users", "waitlist", "windows"],
  // What would look like us, or like someone in charge.
  ...["admin", "administrator", "composer", "heycomposer", "moderator", "new-york-compute", "newyorkcompute"],
  ...["official", "root", "staff", "support", "system", "www"],
]);
