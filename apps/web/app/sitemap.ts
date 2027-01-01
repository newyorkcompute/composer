import type { MetadataRoute } from "next";
import { connection } from "next/server";

import { allPosts } from "@/lib/posts";
import { SITE_URL } from "@/lib/site";
import { personPath } from "@/lib/songs/handles";
import { songsAreOn } from "@/lib/songs/settings";
import { songsForSearch } from "@/lib/songs/songs";

/** What search engines should list. They only trust dates that are right, so pages without a real one have none. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();
  const posts = allPosts();
  const songs = songsAreOn() ? await songsForSearch() : [];
  const artists = new Set(songs.map((song) => song.handle));
  return [
    ...["", "/pricing", "/terms", "/privacy"].map((path) => ({ url: SITE_URL + path })),
    // There is no blog page before the first post.
    ...(posts.length > 0 ? [{ url: `${SITE_URL}/blog`, lastModified: posts[0].date }] : []),
    ...posts.map(({ slug, date }) => ({ url: `${SITE_URL}/blog/${slug}`, lastModified: date })),
    ...[...artists].map((handle) => ({ url: SITE_URL + personPath(handle) })),
    ...songs.map(({ id, publishedAt }) => ({ url: `${SITE_URL}/songs/${id}`, lastModified: publishedAt })),
  ];
}
