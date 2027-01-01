import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Page } from "@/components/Page";
import { PostDate } from "@/components/blog/PostDate";
import { PostPicture } from "@/components/blog/PostPicture";
import { allPosts } from "@/lib/posts";

export const metadata: Metadata = {
  title: "Blog",
  description: "News about Composer, and how it works.",
};

export default function BlogPage() {
  const posts = allPosts();
  // An empty blog looks worse than none.
  if (posts.length === 0) notFound();

  return (
    <Page className="site-width flex flex-col gap-10 pt-[clamp(40px,6vw,88px)]">
      <h1 className="page-title">Blog</h1>
      <ul className="grid grid-cols-[minmax(0,1fr)] gap-3 md:grid-cols-2">
        {posts.map(({ slug, title, description, date, picture }, index) => (
          <li key={slug} className="relative flex flex-col gap-3 rounded-3xl bg-card p-3">
            {/* The title says where the link goes, so the picture stays silent. */}
            <PostPicture
              name={picture}
              alt=""
              sizes="(min-width: 1176px) 800px, (min-width: 768px) 70vw, 140vw"
              className="aspect-16/10 w-full rounded-xl border object-cover object-left-top"
              isFirst={index === 0}
            />
            <div className="flex flex-col gap-1 p-3">
              <PostDate date={date} />
              <h2 className="text-xl leading-[1.4] font-medium text-balance">
                <Link
                  href={`/blog/${slug}`}
                  className="transition-colors after:absolute after:inset-0 after:rounded-3xl hover:text-muted-foreground"
                >
                  {title}
                </Link>
              </h2>
              <p className="text-pretty text-muted-foreground">{description}</p>
            </div>
          </li>
        ))}
      </ul>
    </Page>
  );
}
