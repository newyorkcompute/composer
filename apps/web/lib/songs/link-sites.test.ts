import { expect, test } from "vitest";

import { linkAddress, linkText, siteOf } from "./link-sites";

test.each([
  ["https://x.com/mara", "x"],
  ["https://twitter.com/mara", "x"],
  ["https://www.instagram.com/mara/", "instagram"],
  ["https://mara.bandcamp.com/", "bandcamp"],
  ["https://open.spotify.com/artist/1", "spotify"],
  ["https://maravoss.com/", null],
  // These only look like the real site.
  ["https://notx.com/mara", null],
  ["https://instagram.com.evil.example/mara", null],
  ["https://evil.example/instagram.com", null],
])("knows that %s is on %s", (address, site) => {
  expect(siteOf(address)).toBe(site);
});

test.each([
  ["@mara", "x", "https://x.com/mara"],
  [" mara.voss ", "instagram", "https://instagram.com/mara.voss"],
  ["@mara", "tiktok", "https://tiktok.com/@mara"],
  ["mara", "youtube", "https://youtube.com/@mara"],
  ["mara-voss", "soundcloud", "https://soundcloud.com/mara-voss"],
  ["www.instagram.com/mara", "instagram", "https://www.instagram.com/mara"],
  ["youtube.com/channel/UC1", "youtube", "https://youtube.com/channel/UC1"],
  ["mara.bandcamp.com", "bandcamp", "https://mara.bandcamp.com/"],
  ["maravoss.com", null, "https://maravoss.com/"],
  // Another site's page, or no page at all.
  ["instagram.com/mara", "x", null],
  ["mara", "spotify", null],
  ["mara voss", "x", null],
  ["mara", null, null],
  ["@", "x", null],
] as const)("reads %j for %s as %j", (typed, site, address) => {
  expect(linkAddress(typed, site)).toBe(address);
});

test.each([
  ["https://x.com/mara", "@mara"],
  ["https://www.instagram.com/mara/", "@mara"],
  ["https://www.tiktok.com/@mara", "@mara"],
  ["https://youtube.com/channel/UC1", "youtube.com/channel/UC1"],
  ["https://soundcloud.com/mara-voss", "mara-voss"],
  ["https://soundcloud.com/mara-voss/easy-now", "soundcloud.com/mara-voss/easy-now"],
  ["https://x.com/", "x.com"],
  ["https://twitter.com/mara", "twitter.com/mara"],
  ["https://maravoss.com/", "maravoss.com"],
])("shows %s as %s", (address, text) => {
  expect(linkText(address)).toBe(text);
});
