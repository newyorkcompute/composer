import { count } from "@/lib/analytics";

/** Counts someone who sent the site's link to their Mac from a phone, which SendToMac reports. */
export async function POST(request: Request) {
  // Other sites can't add to our numbers.
  if (request.headers.get("sec-fetch-site") !== "same-origin") return new Response(null, { status: 403 });
  await count("mac link sent");
  return new Response(null, { status: 204 });
}
