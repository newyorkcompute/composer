import { expect, test } from "vitest";

import { parsePost } from "./posts";

const ABOUT = `title: "Hello: a first post"
description: What it says.
date: 2027-01-05
picture: editor
pictureText: The editor`;

test("reads what is at the top of a post, and leaves later lines of dashes in its text", () => {
  expect(parsePost("hello", `---\n${ABOUT}\n---\nFirst.\n\n---\n\nSecond.\n`)).toEqual({
    slug: "hello",
    title: "Hello: a first post",
    description: "What it says.",
    date: "2027-01-05",
    picture: "editor",
    pictureText: "The editor",
    text: "First.\n\n---\n\nSecond.\n",
  });
});

test.each([
  ["has nothing at the top", "Just text.", "posts/hello.md has to start with"],
  ["misses a date", `---\n${ABOUT.replace(/date.*\n/, "")}\n---\nText.`, "date"],
  ["misspells a line", `---\n${ABOUT}\nauthr: Me\n---\nText.`, "authr"],
])("stops the build when a post %s", (_, file, message) => {
  expect(() => parsePost("hello", file)).toThrow(message);
});

test("stops the build when a post's name would break its address", () => {
  expect(() => parsePost("release#1", `---\n${ABOUT}\n---\nText.`)).toThrow("posts/release#1.md can only have");
});
