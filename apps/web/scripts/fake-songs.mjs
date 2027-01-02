import http from "node:http";

/** Someone with two songs, one of them with a comment. The audit opens these pages. */
export const SONG_PAGES = ["/mara-voss", "/songs/long-way-home"];

const PERSON = { handle: "mara-voss", name: "Mara Voss", picture: null };
const PROFILE = {
  ...PERSON,
  account_id: "mara",
  bio: "Late-night pop from a small room.",
  city: "Lisbon",
  links: ["https://instagram.com/mara", "https://example.com/mara"],
  cover: "city",
  cover_picture: null,
  pinned_song: null,
};
const song = (id, title, genre) => ({
  id,
  title,
  genre,
  cover: id,
  cover_picture: null,
  cover_color: null,
  seconds: 75,
  song_likes: [{ count: 3 }],
  song_comments: [{ count: 1 }],
  account_id: "mara",
  description: "Wrote the hook on the train, and kept the first vocal take.",
  lyrics: "Taking the long way home",
  loudness: Array.from({ length: 200 }, (_, index) => 20 + ((index * 37) % 80)),
  ai_companies: ["google"],
  is_listed: true,
  published_at: "2027-01-01T12:00:00Z",
  profiles: PERSON,
});
const SONGS = [song("long-way-home", "Long Way Home", "R&B"), song("easy-now", "Easy Now", "Afrobeats")];
const COMMENT = {
  id: "5b0c3c0e-6f0e-4c55-9d1c-0d2f6f3f7a11",
  account_id: "teo",
  at_seconds: 31,
  text: "That key change gets me every time",
  posted_at: "2027-01-01T13:00:00Z",
  profiles: { handle: "teo-lindqvist", name: "Teo Lindqvist", picture: null },
};

/** The rows that a query asks for, as far as the two pages need it. */
function rowsFor({ pathname, searchParams }) {
  const isWanted = (column, value) => {
    const filter = searchParams.get(column);
    return !filter || filter === `eq.${value}` || (filter.startsWith("neq.") && filter !== `neq.${value}`);
  };
  switch (pathname) {
    case "/rest/v1/profiles":
      return [PROFILE].filter(({ handle }) => isWanted("handle", handle));
    case "/rest/v1/songs":
      return SONGS.filter(({ id }) => isWanted("id", id));
    case "/rest/v1/song_comments":
      return [COMMENT];
    default:
      return [];
  }
}

/** Stands in for Supabase, so that the pages of songs and people can be checked without a database. */
export async function startFakeSongs() {
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, "http://localhost");
    const answer = url.pathname === "/auth/v1/settings" ? { disable_signup: false } : rowsFor(url);
    response.writeHead(200, { "content-type": "application/json", "content-range": "*/0" });
    response.end(JSON.stringify(answer));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const env = {
    SUPABASE_URL: `http://127.0.0.1:${server.address().port}`,
    SUPABASE_PUBLISHABLE_KEY: "publishable",
    SUPABASE_SECRET_KEY: "secret",
    SONGS: "on",
  };
  return { env, stop: () => server.close() };
}
