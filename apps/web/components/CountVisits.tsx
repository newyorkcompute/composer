"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

/** Reports each page that opens to our own server. It keeps nothing in the browser. */
export function CountVisits() {
  const pathname = usePathname();
  useEffect(() => {
    navigator.sendBeacon("/visit", JSON.stringify({ url: location.href, referrer: document.referrer }));
  }, [pathname]);
  return null;
}
