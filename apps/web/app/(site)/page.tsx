import type { ReactNode } from "react";
import type { StaticImageData } from "next/image";
import devicesDark from "../../../../docs/assets/screenshots/devices-dark.png";
import devicesLight from "../../../../docs/assets/screenshots/devices-light.png";
import editDark from "../../../../docs/assets/screenshots/edit-dark.png";
import editLight from "../../../../docs/assets/screenshots/edit-light.png";
import modelsDark from "../../../../docs/assets/screenshots/models-dark.png";
import modelsLight from "../../../../docs/assets/screenshots/models-light.png";
import pluginsDark from "../../../../docs/assets/screenshots/plugins-dark.png";
import pluginsLight from "../../../../docs/assets/screenshots/plugins-light.png";
import vocalsDark from "../../../../docs/assets/screenshots/vocals-dark.png";
import vocalsLight from "../../../../docs/assets/screenshots/vocals-light.png";
import { SongFilm } from "@composer/ui/song-film";
import { AppPicture } from "@/components/site/AppPicture";
import { CodePicture } from "@/components/site/CodePicture";
import { ComputerChoice } from "@/components/site/ComputerChoice";
import { DownloadForMac } from "@/components/site/DownloadForMac";
import { EmailForm } from "@/components/site/EmailForm";
import { FreeOfferLine } from "@/components/site/FreeOfferLine";
import { LatestUpdates } from "@/components/site/LatestUpdates";
import { ModelCompanies } from "@/components/site/ModelCompanies";
import { MoreLink } from "@/components/site/MoreLink";
import { SongPlayer } from "@/components/song-player/SongPlayer";
import { downloadForNewUsers } from "@/lib/mac-download";
import { REPOSITORY_URL } from "@/lib/repository";

export default async function HomePage() {
  const download = await downloadForNewUsers();
  return (
    <main id="content" className="home-page site-width flex flex-col gap-[clamp(80px,10vw,144px)]">
      <div className="flex flex-col gap-[clamp(40px,5vw,72px)] pt-[clamp(40px,6vw,88px)]">
        <div id="download" className="flex flex-col gap-8">
          <div className="flex flex-col gap-5">
            <h1 className="hero-title">
              <span className="block">Make songs with AI.</span>{" "}
              <span className="block">Edit every part.</span>
            </h1>
            <p className="max-w-[44ch] text-lg leading-[30px] text-pretty text-muted-foreground">
              Composer is a music editor for Mac. Ask for a part, change a few bars, or play it
              yourself.
            </p>
          </div>
          {download ? (
            <DownloadForMac url={download}>
              <FreeOfferLine />
            </DownloadForMac>
          ) : (
            <EmailForm list="waitlist" />
          )}
        </div>
        <div className="film-window">
          <SongFilm opensOnSong />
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
          text="Credits cover Google Lyria and the chat, with no API key. You can also add your own keys for Lyria, ElevenLabs or ACE Music."
          more={<ModelCompanies />}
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
          text="EQ, compressor, delay, reverb and twelve more effects. Turn the knobs yourself or ask the chat."
        >
          <PanelPicture
            dark={devicesDark}
            light={devicesLight}
            alt="Effects on a vocal in Composer: an EQ with the live sound behind its curve, a compressor and a delay"
            keeps="start"
          />
        </Feature>
        <Feature
          title="Use your own plugins"
          text="Play Serum, add Kickstart, or ask the chat to adjust them for you."
          more={
            <p className="mt-3 text-sm text-muted-foreground">
              Works with VST3 plugins made for Apple silicon.
            </p>
          }
        >
          <PanelPicture
            dark={pluginsDark}
            light={pluginsLight}
            alt="A pad played by Serum in Composer, with Kickstart 2 and an EQ after it, and the chat saying what it changed in both plugins"
            keeps="all"
          />
        </Feature>
        <Feature
          title="Composer is open source"
          text="Found a bug, or have an idea? Tell us on GitHub."
          more={
            <p className="mt-2 flex flex-wrap gap-x-6 text-sm">
              <MoreLink href={`${REPOSITORY_URL}/issues/new/choose`}>Open an issue</MoreLink>
              <MoreLink href={REPOSITORY_URL}>See the code</MoreLink>
            </p>
          }
        >
          <CodePicture />
        </Feature>
      </div>

      <LatestUpdates />

      {download ? (
        <section id="updates" className="grid items-start gap-x-8 gap-y-6 lg:grid-cols-2">
          <div className="flex flex-col gap-1">
            <h2 className="section-title">Get updates</h2>
            <p className="max-w-[44ch] text-[0.9375rem] leading-6 text-pretty text-muted-foreground">
              Composer runs only on Mac for now. Windows and Linux are on the roadmap, and your answer
              helps us decide which comes first.
            </p>
          </div>
          <EmailForm list="updates">
            <ComputerChoice />
          </EmailForm>
        </section>
      ) : (
        <section
          id="waitlist"
          className="flex flex-col items-center gap-8 py-[clamp(24px,4vw,56px)]"
        >
          <h2 className="page-title text-center">Get early access.</h2>
          <EmailForm list="waitlist" />
        </section>
      )}
    </main>
  );
}

/** One thing Composer does: a few words, and beside them a picture of it. */
function Feature({
  title,
  text,
  more,
  children,
}: {
  title: string;
  text: string;
  /** A note or links under the text. */
  more?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="grid gap-x-8 gap-y-6 grid-cols-[minmax(0,1fr)] rounded-3xl bg-card p-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <div className="flex flex-col gap-1 p-3 lg:justify-end">
        <h2 className="text-xl leading-[1.4] font-medium text-balance">{title}</h2>
        <p className="text-[0.9375rem] leading-6 text-pretty text-muted-foreground">{text}</p>
        {more}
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
            ? "(min-width: 1176px) 720px, (min-width: 1024px) 66vw, (min-width: 768px) 100vw, 680px"
            : "(min-width: 1024px) 1700px, 1300px"
        }
      />
    </div>
  );
}
