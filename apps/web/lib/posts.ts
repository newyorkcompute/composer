import fs from "node:fs";
import path from "node:path";

import { parse } from "yaml";
import { z } from "zod";

const POSTS_FOLDER = path.join(process.cwd(), "posts");

/** The lines between two "---" at the top of a post. posts/README.md explains them. */
const aboutSchema = z.strictObject({
  title: z.string().min(1),
  description: z.string().min(1),
  date: z.iso.date(),
  picture: z.string().min(1),
  pictureText: z.string().min(1),
});

export type Post = z.infer<typeof aboutSchema> & {
  /** The end of its address, from the name of its file. */
  slug: string;
  /** Markdown. */
  text: string;
};

export function parsePost(slug: string, file: string): Post {
  if (!/^[a-z0-9-]+$/.test(slug)) {
    throw new Error(`posts/${slug}.md can only have small letters, numbers and dashes in its name.`);
  }
  const [, about, text] = /^---\r?\n(.*?)\r?\n---\r?\n(.*)$/s.exec(file) ?? [];
  if (about === undefined || text === undefined) {
    throw new Error(`posts/${slug}.md has to start with its title and date between two lines of "---".`);
  }
  const { data, error } = aboutSchema.safeParse(parse(about));
  if (error) throw new Error(`The top of posts/${slug}.md: ${z.prettifyError(error)}`);
  return { ...data, slug, text };
}

/** Every post, newest first. */
export function allPosts(): Post[] {
  return fs
    .readdirSync(POSTS_FOLDER)
    .filter((name) => name.endsWith(".md") && name !== "README.md")
    .map((name) => parsePost(name.slice(0, -3), fs.readFileSync(path.join(POSTS_FOLDER, name), "utf8")))
    .sort((a, b) => b.date.localeCompare(a.date) || a.slug.localeCompare(b.slug));
}
