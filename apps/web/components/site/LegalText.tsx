import type { ReactNode } from "react";

/** Where people write about their data, payments and songs. */
const CONTACT_EMAIL = "siddharthkul1995@gmail.com";

export function ContactLink() {
  return (
    <a href={`mailto:${CONTACT_EMAIL}`} className="underline underline-offset-4">
      {CONTACT_EMAIL}
    </a>
  );
}

/** One heading of the privacy page or the terms, with its text. */
export function Topic({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
      {children}
    </section>
  );
}
