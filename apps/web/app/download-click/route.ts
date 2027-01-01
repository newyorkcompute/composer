import { count } from "@/lib/analytics";

/** Counts a click on "Download for Mac", which DownloadForMac reports. GitHub has the file, so we don't see the download. */
export async function POST(request: Request) {
  // Other sites can't add to our numbers.
  if (request.headers.get("sec-fetch-site") !== "same-origin") return new Response(null, { status: 403 });
  await count("download clicked");
  return new Response(null, { status: 204 });
}
