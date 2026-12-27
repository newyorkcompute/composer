import { describe, expect, it } from "vitest";

import { DEFAULT_OPENAI_BASE_URL, openAiBaseUrlSchema, openAiSetInputSchema, openAiStoredConfigSchema } from "./openai-settings";
import { DEFAULT_OPENAI_MODEL } from "@composer/assistant/chat-models";

describe("openai-settings schema", () => {
  it("uses secure defaults", () => {
    expect(DEFAULT_OPENAI_BASE_URL).toBe("https://api.openai.com/v1");
    expect(DEFAULT_OPENAI_MODEL).toBe("gpt-6.2-sol");
  });

  it("accepts loopback HTTP and rejects remote HTTP", () => {
    expect(openAiBaseUrlSchema.parse("http://localhost/v1/")).toBe(
      "http://localhost/v1",
    );
    expect(() =>
      openAiBaseUrlSchema.parse("http://proxy.example.com/v1"),
    ).toThrow();
  });

  it("rejects credentials, query strings, and hashes in base URLs", () => {
    expect(() =>
      openAiBaseUrlSchema.parse("https://user:pass@api.openai.com/v1"),
    ).toThrow();
    expect(() =>
      openAiBaseUrlSchema.parse("https://api.openai.com/v1?foo=bar"),
    ).toThrow();
    expect(() =>
      openAiBaseUrlSchema.parse("https://api.openai.com/v1#frag"),
    ).toThrow();
  });

  it("parses strict stored and set inputs", () => {
    expect(
      openAiStoredConfigSchema.parse({
        apiKey: "sk-test",
        baseURL: "https://api.openai.com/v1/",
      }),
    ).toEqual({
      apiKey: "sk-test",
      baseURL: "https://api.openai.com/v1",
    });
    expect(
      openAiSetInputSchema.safeParse({
        apiKey: "sk-test",
        extra: "nope",
      }).success,
    ).toBe(false);
  });

  it("bounds API key and model lengths", () => {
    expect(() =>
      openAiSetInputSchema.parse({ apiKey: "x".repeat(513) }),
    ).toThrow();
    expect(() =>
      openAiSetInputSchema.parse({
        apiKey: "sk-test",
        model: "x".repeat(129),
      }),
    ).toThrow();
  });

  it("blocks cloud metadata hosts while allowing private HTTPS proxies", () => {
    expect(() =>
      openAiBaseUrlSchema.parse("https://169.254.169.254/latest/meta-data"),
    ).toThrow();
    expect(() =>
      openAiBaseUrlSchema.parse("https://[fd00:ec2::254]/latest/meta-data"),
    ).toThrow();
    expect(openAiBaseUrlSchema.parse("https://10.0.0.12/v1")).toBe(
      "https://10.0.0.12/v1",
    );
    expect(openAiBaseUrlSchema.parse("https://proxy.corp.example/v1")).toBe(
      "https://proxy.corp.example/v1",
    );
  });
});
