"use client";

import { useEffect, useState, type ComponentType } from "react";
import type { EmailList } from "@/lib/email-lists";
import { onJoined } from "@/lib/list-joined";

const MESSAGES: Record<EmailList, { title: string; description: string }> = {
  waitlist: {
    title: "You’re on the waitlist",
    description: "We’ll email you when you can try Composer.",
  },
  updates: {
    title: "You’re signed up for updates",
    description: "We’ll email you when there’s news about Composer.",
  },
  credits: {
    title: "You’re on the list",
    description: "We’ll email you when you can get more credits.",
  },
};

/** Put it once in the layout. The toast's code is large, so it loads only when somebody joins. */
export function JoinedToast() {
  const [Toaster, setToaster] = useState<ComponentType>();

  useEffect(() => {
    async function show(list: EmailList) {
      // If this fails to load, the form still says that they joined.
      const loaded = await import("@composer/ui/components/toast").catch(() => null);
      if (!loaded) return;
      setToaster(() => loaded.Toaster);
      const { title, description } = MESSAGES[list];
      loaded.toast.success(title, { id: list, description, duration: 8000 });
    }
    return onJoined((list) => void show(list));
  }, []);

  return Toaster && <Toaster />;
}
