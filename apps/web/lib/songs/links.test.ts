import { expect, test } from "vitest";

import { shortAddress, webAddress } from "./links";

test.each([
  ["instagram.com/mara", "https://instagram.com/mara"],
  ["https://maravoss.com", "https://maravoss.com/"],
  ["http://example.org/a?b=c", "http://example.org/a?b=c"],
  ["example.com:8080/x", null],
  ["javascript:alert(1)", null],
  ["mailto:mara@example.com", null],
  ["https://instagram.com@evil.example/", null],
  ["my page", null],
  ["localhost", null],
  [`example.com/${"a".repeat(200)}`, null],
])("reads %j as %j", (typed, address) => {
  expect(webAddress(typed)).toBe(address);
});

test("shows a link without what every link has", () => {
  expect(shortAddress("https://www.instagram.com/mara/")).toBe("instagram.com/mara");
});
