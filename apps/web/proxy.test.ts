import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { expect, test } from "vitest";

import { config } from "./proxy";

const renewsSession = (url: string) => unstable_doesMiddlewareMatch({ config, url });

test.each(["/sid", "/pricing-fan", "/profile", "/following", "/account", "/songs/abc", "/api/account"])("renews the session on %s", (url) => {
  expect(renewsSession(url)).toBe(true);
});

test.each(["/", "/pricing", "/terms", "/privacy", "/sign-in", "/blog", "/blog/a-post", "/sid/picture", "/api/ai/chat"])("leaves %s alone", (url) => {
  expect(renewsSession(url)).toBe(false);
});
