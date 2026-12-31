import { expect, it } from "vitest";

import { assetHost, assetHostOfPage, assetUrl, pageQuery } from "./asset-host";

it("gives the page of each window the host of its own files", () => {
  for (const number of [1, 2, 13]) {
    const search = `?${new URLSearchParams(pageQuery(number))}`;
    expect(assetHostOfPage(search)).toBe(assetHost(number));
  }
  expect(new Set([1, 2, 13].map(assetHost)).size).toBe(3);
  expect(assetUrl(assetHost(2), "assets/a b#1.wav")).toBe("composer-asset://window-2/assets/a%20b%231.wav");
});
