import type { ComponentProps, ReactNode } from "react";
import Link from "next/link";
import { HomeDownloadLink } from "@/components/site/HomeDownloadLink";
import { HomeLink } from "@/components/site/HomeLink";
import { downloadForNewUsers } from "@/lib/mac-download";
import { allPosts } from "@/lib/posts";
import { REPOSITORY_URL } from "@/lib/repository";

const LINK_STYLE =
  "py-2.5 text-muted-foreground transition-colors hover:text-foreground md:py-1.5";

export async function SiteFooter() {
  const isOpen = (await downloadForNewUsers()) !== null;
  return (
    <footer className="site-width mt-[clamp(80px,10vw,144px)] pb-10 text-sm">
      <div className="flex flex-wrap gap-x-8 gap-y-8 border-t pt-8">
        <div className="me-auto flex flex-col gap-1 text-muted-foreground max-md:w-full">
          <div className="flex text-base text-foreground">
            <HomeLink />
          </div>
          <p>The AI-native DAW for Mac.</p>
          <p>© 2026 New York Compute</p>
        </div>
        <LinkGroup name="Product">
          {isOpen && <HomeDownloadLink className={LINK_STYLE}>Download</HomeDownloadLink>}
          <FooterLink href="/#features">Features</FooterLink>
          <FooterLink href="/pricing">Pricing</FooterLink>
          {isOpen && <FooterLink href="/#updates">Windows and Linux</FooterLink>}
          {allPosts().length > 0 && <FooterLink href="/blog">Blog</FooterLink>}
        </LinkGroup>
        <LinkGroup name="Open source">
          <FooterLink href={REPOSITORY_URL}>GitHub</FooterLink>
          <FooterLink href={`${REPOSITORY_URL}/releases`}>All versions</FooterLink>
          <FooterLink href={`${REPOSITORY_URL}/issues/new/choose`}>Report a problem</FooterLink>
        </LinkGroup>
        <LinkGroup name="Legal">
          <FooterLink href="/terms">Terms</FooterLink>
          <FooterLink href="/privacy">Privacy</FooterLink>
        </LinkGroup>
      </div>
    </footer>
  );
}

function LinkGroup({ name, children }: { name: string; children: ReactNode }) {
  return (
    <nav aria-label={name} className="flex min-w-32 flex-col">
      <p className="py-2.5 font-medium">{name}</p>
      {children}
    </nav>
  );
}

function FooterLink(props: Omit<ComponentProps<typeof Link>, "className">) {
  return <Link {...props} className={LINK_STYLE} />;
}
