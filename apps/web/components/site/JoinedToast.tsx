"use client";

import { useEffect, useState, type ComponentType } from "react";
import { onWaitlistJoined } from "@/lib/waitlist-joined";

/** Put it once in the layout. The toast's code is large, so it loads only when somebody joins. */
export function JoinedToast() {
  const [Toaster, setToaster] = useState<ComponentType>();

  useEffect(() => {
    async function show() {
      // If this fails to load, the form still says that they joined.
      const loaded = await import("@composer/ui/components/toast").catch(() => null);
      if (!loaded) return;
      setToaster(() => loaded.Toaster);
      loaded.toast.success("You’re on the waitlist", {
        id: "waitlist",
        description: "We’ll email you when you can try Composer.",
        duration: 8000,
      });
    }
    return onWaitlistJoined(() => void show());
  }, []);

  return Toaster && <Toaster />;
}
