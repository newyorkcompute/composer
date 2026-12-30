# Blog posts

Each file in this folder is a post at `/blog/<name of the file>`. The name of the file can only have small letters, numbers and dashes. Until there is a post, the site has no blog page and no link to it. This repository is public, so a post can be read as soon as it is pushed to any branch.

A post starts like this, and the rest is Markdown:

```markdown
---
title: Introducing Composer
description: One sentence for the list of posts, search engines and shared links.
date: 2027-01-05
picture: editor
pictureText: What the picture shows, for people who can't see it.
---
```

- **Pictures:** `picture` is the name of a pair in `docs/assets/screenshots`. `editor` is `editor-dark.png` and `editor-light.png`. To show one in the text, write `![What it shows](edit)`.
- **Order:** the newest `date` comes first. A later date doesn't hold a post back.
- **Headings:** start at `##`, because the title is the page's first heading.
- **Quotes:** a title with a colon in it needs quotes around it.

`npm run audit:web` checks the list and one post.
