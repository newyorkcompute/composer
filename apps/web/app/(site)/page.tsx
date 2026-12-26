import type { ReactNode } from "react";
import { EditDemo } from "@/components/edit-demo/EditDemo";
import { CreditCalculator } from "@/components/site/CreditCalculator";
import { PlanCards } from "@/components/site/PlanCards";
import { Questions } from "@/components/site/Questions";
import { WaitlistForm } from "@/components/site/WaitlistForm";

const STRENGTHS = [
  {
    title: "Bring your own recording",
    text: "Drop in a guitar take or a voice memo. Composer finds its tempo and key, so new parts fit it.",
  },
  {
    title: "Ask, then edit by hand",
    text: "Every AI part lands as a clip on its own track. Cut it, move it, mix it or ask again.",
  },
  {
    title: "Every model, one account",
    text: "Lyria for music, and GPT, Claude or Gemini for chat. Pick one and pay a single bill.",
  },
];

export default function HomePage() {
  return (
    <main className="flex flex-col gap-[clamp(72px,10vw,128px)] pt-[clamp(36px,6vw,80px)]">
      <div className="site-width flex flex-col gap-[clamp(32px,4vw,52px)]">
        <div className="flex max-w-3xl flex-col gap-5">
          <h1 className="text-[clamp(2.75rem,8.4vw,5.5rem)] leading-[0.98] font-semibold tracking-[-0.045em]">
            Change four bars. Keep the rest.
          </h1>
          <p className="max-w-[56ch] text-[clamp(1.0625rem,2vw,1.25rem)] text-pretty text-muted-foreground">
            Composer is a music editor for the Mac with AI that writes parts, fixes bars and fits
            new layers to your own recordings. No API keys. It isn’t out yet, so join the waitlist
            to try it first.
          </p>
          <WaitlistForm />
        </div>
        <EditDemo />
      </div>

      <div className="site-width grid grid-cols-[repeat(auto-fit,minmax(min(280px,100%),1fr))] gap-x-7 gap-y-9">
        {STRENGTHS.map(({ title, text }) => (
          <section key={title} className="flex flex-col gap-2 border-t border-border pt-4.5">
            <h2 className="text-[1.1875rem] font-semibold tracking-tight">{title}</h2>
            <p className="text-pretty text-muted-foreground">{text}</p>
          </section>
        ))}
      </div>

      <section id="pricing" className="site-width flex scroll-mt-8 flex-col gap-8">
        <div className="flex flex-col gap-3">
          <SectionTitle>The editor is free. Pay for the AI.</SectionTitle>
          <p className="text-pretty text-muted-foreground">
            Credits cover music and chat, and you always see how many are left. These are our
            planned prices and may still change before launch.
          </p>
        </div>
        <PlanCards />
        <CreditCalculator />
      </section>

      <section className="site-width">
        <div className="flex max-w-3xl flex-col gap-4">
          <SectionTitle>Before you sign up</SectionTitle>
          <Questions />
        </div>
      </section>

      <section id="waitlist" className="site-width flex scroll-mt-8 flex-col gap-5">
        <SectionTitle>Be one of the first to try it</SectionTitle>
        <WaitlistForm />
      </section>
    </main>
  );
}

function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <h2 className="text-[clamp(1.75rem,4.4vw,2.75rem)] leading-[1.08] font-semibold tracking-[-0.03em] text-balance">
      {children}
    </h2>
  );
}
