import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { Skeleton } from "@composer/ui/components/skeleton";

import { Loading, Page } from "@/components/Page";
import { CreateProfile } from "@/components/songs/CreateProfile";
import { currentAccount } from "@/lib/account";
import { signInPath } from "@/lib/next-path";
import { personPath } from "@/lib/songs/handles";
import { profileOf } from "@/lib/songs/profiles";
import { songsAreOn } from "@/lib/songs/settings";

export const metadata: Metadata = { title: "Your profile", robots: { index: false } };

/** Leads everyone to their own page, and lets people who have none make one. */
export default function ProfilePage() {
  return (
    <Page className="site-width pt-[clamp(28px,4vw,56px)]">
      <div className="max-w-md">
        <Loading
          shapes={
            <div role="status" aria-label="Loading your profile">
              <Skeleton className="h-11 w-72 max-w-full" />
              <Skeleton className="mt-3.5 h-4 w-full" />
            </div>
          }
        >
          <NewProfile />
        </Loading>
      </div>
    </Page>
  );
}

async function NewProfile() {
  await connection();
  if (!songsAreOn()) notFound();
  const account = (await currentAccount()) ?? redirect(signInPath("/profile"));
  const profile = await profileOf(account.id);
  if (profile) redirect(personPath(profile.handle));
  return (
    <>
      <h1 className="page-title">Create your profile</h1>
      <p className="mt-2 mb-8 text-pretty text-muted-foreground">
        A page with your picture, a few words about you and the songs you publish. Everyone can see it, and you
        don’t need a song to start.
      </p>
      <CreateProfile googlePicture={account.picture} />
    </>
  );
}
