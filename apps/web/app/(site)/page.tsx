import type { ReactNode } from "react";
import type { StaticImageData } from "next/image";
import devicesDark from "../../../../docs/assets/screenshots/devices-dark.png";
import devicesLight from "../../../../docs/assets/screenshots/devices-light.png";
import editDark from "../../../../docs/assets/screenshots/edit-dark.png";
import editLight from "../../../../docs/assets/screenshots/edit-light.png";
import editorDark from "../../../../docs/assets/screenshots/editor-dark.png";
import editorLight from "../../../../docs/assets/screenshots/editor-light.png";
import editorPhoneDark from "../../../../docs/assets/screenshots/editor-phone-dark.png";
import editorPhoneLight from "../../../../docs/assets/screenshots/editor-phone-light.png";
import modelsDark from "../../../../docs/assets/screenshots/models-dark.png";
import modelsLight from "../../../../docs/assets/screenshots/models-light.png";
import vocalsDark from "../../../../docs/assets/screenshots/vocals-dark.png";
import vocalsLight from "../../../../docs/assets/screenshots/vocals-light.png";
import { AppPicture } from "@/components/site/AppPicture";
import { SongPlayer } from "@/components/song-player/SongPlayer";
import { WaitlistForm } from "@/components/site/WaitlistForm";

export default function HomePage() {
  return (
    <main id="content" className="site-width flex flex-col gap-[clamp(80px,10vw,144px)]">
      <div className="flex flex-col gap-[clamp(40px,5vw,72px)] pt-[clamp(40px,6vw,88px)]">
        <div className="flex flex-col gap-8">
          <div className="flex flex-col gap-3">
            <h1 className="page-title">
              {/* Each sentence stays whole, so a phone doesn’t split "with AI". */}
              <span className="inline-block">Make songs with AI.</span>{" "}
              <span className="inline-block">Edit every part.</span>
            </h1>
            <p className="max-w-[44ch] text-lg text-pretty text-muted-foreground">
              Composer is a music editor for Mac. Ask for a part, change a few bars, or play it
              yourself.
            </p>
          </div>
          <WaitlistForm />
        </div>
        <div className="editor-window">
          <AppPicture
            dark={editorDark}
            light={editorLight}
            phone={{ dark: editorPhoneDark, light: editorPhoneLight }}
            alt="A song open in Composer: samples on the left, vocal, drum, bass and keys tracks in the middle, and the chat on the right"
            sizes="(min-width: 1320px) 1280px, (min-width: 768px) 100vw, 900px"
            isFirst
          />
        </div>
        <SongPlayer />
      </div>

      <div className="flex flex-col gap-3">
        <Feature
          title="Change only the bars you pick"
          text="Ask for a new drum fill in bars 17 to 20. The rest of the song stays the same."
        >
          <PanelPicture
            dark={editDark}
            light={editLight}
            alt="A new drum fill in bars 17 to 20 of a song in Composer, and the chat saying that every other bar is as it was"
            keeps="all"
          />
        </Feature>
        <Feature
          title="Pick your music model"
          text="Use Google Lyria, ElevenLabs or ACE Music with your own API keys, and switch any time."
        >
          <PanelPicture
            dark={modelsDark}
            light={modelsLight}
            alt="The model menu in Composer’s chat, with ElevenLabs, Google Lyria and ACE Music under Music"
            keeps="all"
          />
        </Feature>
        <Feature
          title="Build on your own recordings"
          text="Drop in a guitar take or a voice memo. Composer finds the tempo and key, and new parts follow."
        >
          <PanelPicture
            dark={vocalsDark}
            light={vocalsLight}
            alt="The end of an AI vocal in Composer’s audio editor, with its waveform and its lyrics"
            keeps="end"
          />
        </Feature>
        <Feature
          title="Mix in the same place"
          text="EQ, compressor, delay, reverb and ten more effects. Turn the knobs yourself or ask the chat."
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
        <h2 className="page-title text-center">Get early access.</h2>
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

/** A panel of the app at a size that can be read. What doesn't fit is cut off. */
function PanelPicture({
  keeps,
  ...picture
}: {
  alt: string;
  dark: StaticImageData;
  light: StaticImageData;
  /** The end of the panel that stays in view. "all" cuts nothing off, except on a phone. */
  keeps: "start" | "end" | "all";
}) {
  return (
    <div className="panel-picture" data-keeps={keeps}>
      <AppPicture
        {...picture}
        sizes={
          keeps === "all"
            ? "(min-width: 1024px) 66vw, (min-width: 768px) 100vw, 680px"
            : "(min-width: 1024px) 1700px, 1300px"
        }
      />
    </div>
  );
}
