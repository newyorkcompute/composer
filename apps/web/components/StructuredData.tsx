/** Facts about a page for search engines, in the words of schema.org. Nobody sees them on the page. */
export function StructuredData({ data }: { data: Record<string, unknown> }) {
  // People write their own names and bios, and "</script>" in one would end the tag.
  const json = JSON.stringify({ "@context": "https://schema.org", ...data }).replaceAll("<", "\\u003c");
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json }} />;
}
