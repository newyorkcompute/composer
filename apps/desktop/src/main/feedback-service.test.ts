import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";

import { FeedbackService } from "./feedback-service";
import { PostHog } from "./posthog";

const ID = "3f0c4d2e-6a57-4b8f-9d43-0a4b7a7f2c11";
const system = { name: "Mac OS X", version: "26.2" };
const servers: ReturnType<typeof createServer>[] = [];

/** Stands in for PostHog and keeps what it gets. */
async function startPostHog(status = 200) {
  const received: { url?: string; body: { properties: Record<string, unknown> } & Record<string, unknown> }[] = [];
  const server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    received.push({ url: request.url, body: JSON.parse(body) });
    response.writeHead(status).end("{}");
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const service = new FeedbackService(
    new PostHog({ appVersion: "0.1.0", system, serverUrl: `http://127.0.0.1:${port}` }),
  );
  return { received, service };
}

describe("FeedbackService", () => {
  afterEach(() => servers.splice(0).forEach((server) => server.close()));

  it("answers the survey, without the address it comes from", async () => {
    const { received, service } = await startPostHog();
    await service.send({ id: ID, topic: "An idea", message: "Add swing", email: "a@example.com" });

    const [{ url, body }] = received;
    expect(url).toBe("/i/v0/e/");
    expect(body).toMatchObject({ event: "survey sent", distinct_id: ID });
    const { properties } = body;
    const questions = properties.$survey_questions as { id: string; question: string }[];
    expect(questions.map(({ id, question }) => [question, properties[`$survey_response_${id}`]])).toEqual([
      ["What is it about?", "An idea"],
      ["Your feedback", "Add swing"],
      ["Email, if you’d like a reply", "a@example.com"],
    ]);
    expect(properties).toMatchObject({
      $survey_submission_id: ID,
      $survey_completed: true,
      $app_version: "0.1.0",
      $os: "Mac OS X",
      $ip: "0.0.0.0",
      $geoip_disable: true,
    });
  });

  it("leaves out questions without an answer", async () => {
    const { received, service } = await startPostHog();
    await service.send({ id: ID, message: "Add swing" });
    const { properties } = received[0]!.body;
    expect(Object.keys(properties).filter((key) => key.startsWith("$survey_response_"))).toHaveLength(1);
  });

  it("fails when PostHog refuses it", async () => {
    const { service } = await startPostHog(503);
    await expect(service.send({ id: ID, message: "Add swing" })).rejects.toThrow("503");
  });
});
