import { currentAccount } from "@/lib/account";

export type AccountAnswer = { email: string; picture: string | null } | null;

/** Who is signed in, for the header: the pages under it are the same for everyone. */
export async function GET() {
  const account = await currentAccount();
  const answer: AccountAnswer = account && { email: account.email, picture: account.picture ?? null };
  return Response.json(answer, { headers: { "Cache-Control": "private, no-store" } });
}
