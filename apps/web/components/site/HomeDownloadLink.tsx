"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ComponentProps } from "react";
import { requestDownload } from "@/lib/download-request";

/** Goes to the home page's download button and, on a Mac, presses it. The app is no use elsewhere. */
export function HomeDownloadLink(props: Omit<ComponentProps<typeof Link>, "href" | "onNavigate">) {
  const isHome = usePathname() === "/";
  return (
    <Link
      {...props}
      href="/#download"
      onNavigate={(event) => {
        if (!isMac()) return;
        // Changing the address could stop a download that has just started.
        if (isHome) event.preventDefault();
        requestDownload();
      }}
    />
  );
}

/** An iPad says that it is a Mac, but no Mac has a touch screen. */
const isMac = () => navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints === 0;
