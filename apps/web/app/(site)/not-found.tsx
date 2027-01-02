import type { Metadata } from "next";

import { PageNotFound } from "@/components/PageNotFound";

export const metadata: Metadata = { title: "Page not found" };

/** For missing people, songs and posts. The layout here already has the logo, so the page for the rest would repeat it. */
export default function NotFound() {
  return <PageNotFound />;
}
