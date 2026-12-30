import { createPublicKey, verify, type JsonWebKey } from "node:crypto";
import { z } from "zod";

const CLOCK_TOLERANCE_SECONDS = 5;

const headerSchema = z.object({ alg: z.literal("RS256"), kid: z.string() });

const claimsSchema = z.object({
  iss: z.string(),
  aud: z.union([z.string(), z.array(z.string())]),
  sub: z.string().min(1),
  exp: z.number(),
  nonce: z.string(),
  email: z.string().min(1).optional(),
});

export const jwksSchema = z.object({ keys: z.array(z.looseObject({ kid: z.string().optional() })) });

const decode = (part: string | undefined): unknown =>
  JSON.parse(Buffer.from(part ?? "", "base64url").toString());

/** Who signed in, once it is certain that OpenAI wrote the token for this sign-in. Throws otherwise. */
export function readIdToken(
  token: string,
  expected: { issuer: string; clientId: string; nonce: string; keys: z.infer<typeof jwksSchema> },
): { subject: string; email: string } {
  const [head, body, signature] = token.split(".");
  const { kid } = headerSchema.parse(decode(head));
  const jwk = expected.keys.keys.find((key) => key.kid === kid);
  const isSigned =
    jwk !== undefined &&
    verify(
      "RSA-SHA256",
      Buffer.from(`${head}.${body}`),
      createPublicKey({ key: jwk as JsonWebKey, format: "jwk" }),
      Buffer.from(signature ?? "", "base64url"),
    );
  if (!isSigned) throw new Error("The sign-in is not signed by OpenAI.");

  const { iss, aud, sub, exp, nonce, email } = claimsSchema.parse(decode(body));
  const isForUs =
    iss === expected.issuer &&
    [aud].flat().includes(expected.clientId) &&
    nonce === expected.nonce &&
    exp + CLOCK_TOLERANCE_SECONDS > Date.now() / 1000;
  if (!isForUs) throw new Error("The sign-in is not for Composer.");
  return { subject: sub, email: email ?? "ChatGPT account" };
}
