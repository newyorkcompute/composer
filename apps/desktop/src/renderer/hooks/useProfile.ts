"use client";

import { useEffect, useState } from "react";

import { toast } from "@composer/ui/components/toast";
import { useComposerSignIn } from "./useComposerSignIn";

export type Profile = ReturnType<typeof useProfile>;

/** Who is signed in to Composer, with their picture. */
export function useProfile() {
  const account = useComposerSignIn();
  const { error } = account;
  const email = account.status?.email ?? null;
  const [loaded, setLoaded] = useState<{ email: string; picture: string | null } | null>(null);

  useEffect(() => {
    if (!email) return;
    let isCurrent = true;
    void window.composer.account.getPicture().then((picture) => {
      if (isCurrent) setLoaded({ email, picture });
    });
    return () => {
      isCurrent = false;
    };
  }, [email]);

  // A closed menu has no place for it.
  useEffect(() => {
    if (error) toast({ type: "error", title: error });
  }, [error]);

  return {
    ...account,
    email,
    name: account.status?.name ?? email,
    // Someone else's picture must not stay while theirs loads.
    picture: loaded?.email === email ? loaded.picture : null,
  };
}
