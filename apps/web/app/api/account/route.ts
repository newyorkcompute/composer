import { currentAccount } from "@/lib/account";
import { personPath } from "@/lib/songs/handles";
import { profileOf } from "@/lib/songs/profiles";
import { songsAreOn } from "@/lib/songs/settings";

type ProfilePath = `/${string}`;

export type AccountAnswer = {
  email: string;
  picture: string | null;
  /** Their page, or where they can make one. Null while songs are off. */
  profilePath: ProfilePath | null;
} | null;

async function profilePathOf(accountId: string): Promise<ProfilePath | null> {
  if (!songsAreOn()) return null;
  const profile = await profileOf(accountId);
  return profile ? personPath(profile.handle) : "/profile";
}

/** Who is signed in, for the header: the pages under it are the same for everyone. */
export async function GET() {
  const account = await currentAccount();
  const answer: AccountAnswer = account && {
    email: account.email,
    picture: account.picture ?? null,
    profilePath: await profilePathOf(account.id),
  };
  return Response.json(answer, { headers: { "Cache-Control": "private, no-store" } });
}
