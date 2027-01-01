import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Page } from "@/components/Page";
import { PostDate } from "@/components/blog/PostDate";
import { PostPicture } from "@/components/blog/PostPicture";
import { POST_SIZES, PostText } from "@/components/blog/PostText";
import { StructuredData } from "@/components/StructuredData";
import { allPosts } from "@/lib/posts";
import { screenshot } from "@/lib/screenshot";
import { SITE_URL } from "@/lib/site";

/** Without it, an address that isn't a post says "not found" with the status of a page that exists. */
export const ensureStatic = "navigation";

/** Next.js needs one address to build, also before the first post. This one is not found. */
const NO_POSTS = [{ slug: "none" }];

export function generateStaticParams() {
  const posts = allPosts().map(({ slug }) => ({ slug }));
  return posts.length > 0 ? posts : NO_POSTS;
}

async function postAt({ params }: PageProps<"/blog/[slug]">) {
  const { slug } = await params;
  return allPosts().find((post) => post.slug === slug) ?? notFound();
}

export async function generateMetadata(props: PageProps<"/blog/[slug]">): Promise<Metadata> {
  const { title, description, date, picture, pictureText } = await postAt(props);
  const { src, width, height } = await screenshot(picture, "dark");
  return {
    title,
    description,
    openGraph: {
      type: "article",
      title,
      description,
      publishedTime: date,
      images: { url: src, width, height, alt: pictureText },
    },
    twitter: { card: "summary_large_image" },
  };
}

export default async function PostPage(props: PageProps<"/blog/[slug]">) {
  const { title, description, date, picture, pictureText, text } = await postAt(props);
  const { src } = await screenshot(picture, "dark");
  return (
    <Page className="site-width pt-[clamp(40px,6vw,88px)]">
      <StructuredData
        data={{
          "@type": "BlogPosting",
          headline: title,
          description,
          datePublished: date,
          image: SITE_URL + src,
          author: { "@type": "Organization", name: "New York Compute", url: `${SITE_URL}/` },
        }}
      />
      <article className="mx-auto flex max-w-[720px] flex-col gap-10">
        <header className="flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <Link href="/blog" className="py-3 transition-colors hover:text-muted-foreground">
              Blog
            </Link>
            <span aria-hidden className="text-muted-foreground">
              ·
            </span>
            <PostDate date={date} />
          </div>
          <h1 className="page-title">{title}</h1>
        </header>
        <PostPicture
          name={picture}
          alt={pictureText}
          sizes={POST_SIZES}
          className="h-auto w-full rounded-xl border"
          isFirst
        />
        <PostText>{text}</PostText>
      </article>
    </Page>
  );
}
