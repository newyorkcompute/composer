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
import { WaitlistForm } from "@/components/site/WaitlistForm";

export default function HomePage() {
  return (
    <main id="content" className="site-width flex flex-col gap-[clamp(80px,10vw,144px)]">
      <div className="flex flex-col gap-[clamp(40px,5vw,72px)] pt-[clamp(40px,6vw,88px)]">
        <div className="flex flex-col gap-8">
          <h1 className="page-title max-w-[24ch]">
            The AI music editor for Mac that changes only the bars you pick.
          </h1>
          <WaitlistForm />
        </div>
        <div className="editor-window">
          <AppPicture
            dark={editorDark}
            light={editorLight}
            alt="A song open in Composer: samples on the left, vocal, drum, bass and keys tracks in the middle, and the chat on the right"
            sizes="(min-width: 1320px) 1280px, (min-width: 768px) 100vw, 900px"
            isFirst
          />
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <Feature
          title="Change four bars, keep the rest"
          text="Ask for a drum break or a bass line. Every other bar stays exactly as it was."
        >
          <EditDemo />
        </Feature>
        <Feature
          title="Start with your own recording"
          text="Drop in a guitar take or a voice memo. New parts follow its tempo and key, and you can edit them all by hand."
        >
          <PanelPicture
            dark={vocalsDark}
            light={vocalsLight}
            alt="The end of an AI vocal in Composer’s audio editor, with its waveform and its lyrics"
            keeps="end"
          />
        </Feature>
        <Feature
          title="Mix it with real effects"
          text="EQ, compressor, delay, reverb and ten more. Let the chat set them, or turn every knob yourself."
        >
          <PanelPicture
            dark={devicesDark}
            light={devicesLight}
            alt="Effects on a vocal in Composer: an EQ with the live sound behind its curve, a compressor and a delay"
            keeps="start"
          />
        </Feature>
      </div>

      <section
        id="waitlist"
        className="flex flex-col items-center gap-8 py-[clamp(24px,4vw,56px)]"
      >
        <h2 className="page-title text-center">Be one of the first to try it.</h2>
        <WaitlistForm />
      </section>
    </main>
  );
}

/** One thing Composer does: a few words, and beside them the app doing it. */
function Feature({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <section className="grid gap-x-8 gap-y-6 grid-cols-[minmax(0,1fr)] rounded-3xl bg-card p-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <div className="flex flex-col gap-1 p-3 text-xl leading-[1.4] lg:justify-end">
        <h2 className="font-medium text-balance">{title}</h2>
        <p className="text-pretty text-muted-foreground">{text}</p>
      </div>
      {children}
    </section>
  );
}

/** A panel of the app at a size that can be read. What doesn't fit is cut off on one side. */
function PanelPicture({
  keeps,
  ...picture
}: {
  alt: string;
  dark: StaticImageData;
  light: StaticImageData;
  /** The end of the panel that stays in view. */
  keeps: "start" | "end";
}) {
  return (
    <div className="panel-picture" data-keeps={keeps}>
      <AppPicture {...picture} sizes="(min-width: 1024px) 1700px, 1300px" />
    </div>
  );
}
