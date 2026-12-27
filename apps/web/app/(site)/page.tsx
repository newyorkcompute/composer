import type { ReactNode } from "react";
import type { StaticImageData } from "next/image";
import devicesDark from "../../../../docs/assets/screenshots/devices-dark.png";
import devicesLight from "../../../../docs/assets/screenshots/devices-light.png";
import editorDark from "../../../../docs/assets/screenshots/editor-dark.png";
import editorLight from "../../../../docs/assets/screenshots/editor-light.png";
import vocalsDark from "../../../../docs/assets/screenshots/vocals-dark.png";
import vocalsLight from "../../../../docs/assets/screenshots/vocals-light.png";
import { EditDemo } from "@/components/edit-demo/EditDemo";
import { AppPicture } from "@/components/site/AppPicture";
import { Arrangement } from "@/components/site/Arrangement";
import { CreditCalculator } from "@/components/site/CreditCalculator";
import { PlanCards } from "@/components/site/PlanCards";
import { Questions } from "@/components/site/Questions";
import { WaitlistForm } from "@/components/site/WaitlistForm";

export default function HomePage() {
  return (
    <main className="flex flex-col gap-[clamp(88px,11vw,168px)] overflow-x-clip pt-[clamp(28px,4.5vw,64px)]">
      <div className="site-width flex flex-col gap-[clamp(36px,4.5vw,64px)]">
        <div className="grid items-end gap-x-16 gap-y-8 lg:grid-cols-[minmax(0,1fr)_400px]">
          <h1 className="text-[clamp(2rem,10.4vw,6.2rem)] leading-[1.04] font-semibold tracking-[-0.045em] lg:text-[min(6.2rem,calc((100vw-520px)/8.1))]">
            Change <span className="headline-clip">four bars.</span>
            <br />
            Keep the rest.
          </h1>
          <div className="flex flex-col gap-6">
            <p className="text-lg text-pretty text-muted-foreground">
              Composer is a music editor for the Mac. Its AI writes parts, fixes bars and fits new
              layers to your own recordings.
            </p>
            <WaitlistForm />
          </div>
        </div>
        <EditDemo />
      </div>

      <div className="flex flex-col gap-[clamp(64px,7vw,104px)]">
        <Feature
          title="Ask for a part, then edit it by hand"
          text="Every AI part lands as a clip on its own track. Cut it, move it, mix it or ask for another take."
          dark={vocalsDark}
          light={vocalsLight}
          alt="The end of an AI vocal in Composer’s audio editor, with its waveform and its lyrics"
          keeps="end"
        />
        <Feature
          title="Mix it with real effects"
          text="EQ, compressor, delay, reverb and ten more, on any track. The chat can set them for you, and you can turn every knob."
          dark={devicesDark}
          light={devicesLight}
          alt="Effects on a vocal in Composer: an EQ with the live sound behind its curve, a compressor and a delay"
          keeps="start"
        />
      </div>

      <section className="flex flex-col gap-[clamp(32px,4vw,56px)]">
        <div className="site-width flex flex-col gap-[clamp(20px,3vw,40px)]">
          <SectionTitle>Start with your own recording</SectionTitle>
          <div className="grid gap-x-16 gap-y-6 text-lg text-muted-foreground md:grid-cols-2">
            <p className="max-w-[52ch] text-pretty">
              Drop in a guitar take, a voice memo or a loop. Composer finds its tempo and key, so
              the parts you ask for fit what you played.
            </p>
            <p className="max-w-[52ch] text-pretty">
              Lyria makes the music, and GPT, Claude or Gemini runs the chat. Pick the one you like.
              One account covers them all, with no API keys.
            </p>
          </div>
        </div>
        <div className="editor-window">
          <AppPicture
            dark={editorDark}
            light={editorLight}
            alt="A song open in Composer: samples on the left, vocal, drum, bass and keys tracks in the middle, and the chat on the right"
            sizes="(min-width: 1320px) 1280px, (min-width: 768px) 100vw, 900px"
            className="app-picture"
          />
        </div>
      </section>

      <section id="pricing" className="site-width flex scroll-mt-8 flex-col gap-10">
        <div className="grid items-end gap-x-16 gap-y-4 lg:grid-cols-2">
          <SectionTitle>The editor is free. Pay for the AI.</SectionTitle>
          <p className="max-w-[52ch] text-pretty text-muted-foreground">
            Credits cover music and chat, and you always see how many are left. These are our
            planned prices and may still change before launch.
          </p>
        </div>
        <div className="flex flex-col gap-(--panel-gap)">
          <PlanCards />
          <CreditCalculator />
        </div>
      </section>

      <section className="site-width grid gap-x-16 gap-y-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <SectionTitle>Before you sign up</SectionTitle>
        <Questions />
      </section>

      <section id="waitlist" className="bleed scroll-mt-8 items-center gap-y-12">
        <div className="flex max-w-lg flex-col gap-6">
          <SectionTitle>Be one of the first to try it</SectionTitle>
          <WaitlistForm />
        </div>
        <Arrangement />
      </section>
    </main>
  );
}

function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <h2 className="text-[clamp(2rem,4.6vw,3.5rem)] leading-[1.08] font-semibold tracking-[-0.035em] text-balance">
      {children}
    </h2>
  );
}

/** A panel of the app, drawn large. It runs off one side of the page, as a timeline does. */
function Feature({
  title,
  text,
  alt,
  dark,
  light,
  keeps,
}: {
  title: string;
  text: string;
  alt: string;
  dark: StaticImageData;
  light: StaticImageData;
  /** The end of the panel that stays in view. */
  keeps: "start" | "end";
}) {
  return (
    <section className="flex flex-col gap-[clamp(24px,3vw,40px)]">
      <div className="site-width grid items-end gap-x-16 gap-y-3 lg:grid-cols-2">
        <h2 className="text-[clamp(1.75rem,3.4vw,2.5rem)] leading-[1.12] font-semibold tracking-[-0.03em] text-balance">
          {title}
        </h2>
        <p className="max-w-[52ch] text-lg text-pretty text-muted-foreground">{text}</p>
      </div>
      <div className="panel-strip" data-keeps={keeps}>
        <AppPicture
          dark={dark}
          light={light}
          alt={alt}
          sizes="(min-width: 1024px) 1700px, 1150px"
          className="app-picture"
        />
      </div>
    </section>
  );
}
