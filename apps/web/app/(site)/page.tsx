import type { Metadata, ResolvingMetadata } from "next";
import type { StaticImageData } from "next/image";
import Link from "next/link";
import devicesDark from "../../../../docs/assets/screenshots/devices-dark.png";
import devicesLight from "../../../../docs/assets/screenshots/devices-light.png";
import editDark from "../../../../docs/assets/screenshots/edit-dark.png";
import editLight from "../../../../docs/assets/screenshots/edit-light.png";
import midiDark from "../../../../docs/assets/screenshots/midi-dark.png";
import midiLight from "../../../../docs/assets/screenshots/midi-light.png";
import modelsDark from "../../../../docs/assets/screenshots/models-dark.png";
import modelsLight from "../../../../docs/assets/screenshots/models-light.png";
import pluginsDark from "../../../../docs/assets/screenshots/plugins-dark.png";
import pluginsLight from "../../../../docs/assets/screenshots/plugins-light.png";
import spliceDark from "../../../../docs/assets/screenshots/splice-dark.png";
import spliceLight from "../../../../docs/assets/screenshots/splice-light.png";
import vocalsDark from "../../../../docs/assets/screenshots/vocals-dark.png";
import vocalsLight from "../../../../docs/assets/screenshots/vocals-light.png";
import { Button } from "@composer/ui/components/button";
import { Page } from "@/components/Page";
import { BandDemo } from "@/components/band-demo/BandDemo";
import { DemoSongs } from "@/components/demo-songs/DemoSongs";
import { HearSongButton } from "@/components/demo-songs/HearSongButton";
import { AppPicture } from "@/components/site/AppPicture";
import { DownloadForMac } from "@/components/site/DownloadForMac";
import { EmailForm } from "@/components/site/EmailForm";
import { Ending } from "@/components/site/Ending";
import { FeaturePicker } from "@/components/site/FeaturePicker";
import { FreeOfferLine } from "@/components/site/FreeOfferLine";
import { Hero } from "@/components/site/Hero";
import { StructuredData } from "@/components/StructuredData";
import { LatestUpdates } from "@/components/site/LatestUpdates";
import { ModelCompanies } from "@/components/site/ModelCompanies";
import { downloadForNewUsers } from "@/lib/mac-download";
import { REPOSITORY_URL } from "@/lib/repository";
import { COMPOSER_ON_X, SITE_URL } from "@/lib/site";
import { songsAreOn } from "@/lib/songs/settings";

/** As in .feature-pictures. */
const FRAME_RATIO = 28 / 15;

/** Tells search engines what to call the site, who makes it, and that Composer is a free Mac app. */
const ABOUT_COMPOSER = {
  "@graph": [
    { "@type": "WebSite", name: "Composer", alternateName: "heycomposer.com", url: `${SITE_URL}/` },
    {
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
      name: "New York Compute",
      url: `${SITE_URL}/`,
      logo: `${SITE_URL}/apple-icon.png`,
      sameAs: "https://github.com/newyorkcompute",
    },
    {
      "@type": "SoftwareApplication",
      name: "Composer",
      description: "The AI-native DAW for Mac.",
      url: `${SITE_URL}/`,
      applicationCategory: "MultimediaApplication",
      operatingSystem: "macOS 13 or later",
      offers: { "@type": "Offer", price: 0, priceCurrency: "USD" },
      sameAs: [REPOSITORY_URL, COMPOSER_ON_X],
      publisher: { "@id": `${SITE_URL}/#organization` },
    },
  ],
};

/** Without a title for shared links, Messages cuts "Composer:" off the page's own and shows the rest. */
export async function generateMetadata(_: PageProps<"/">, parent: ResolvingMetadata): Promise<Metadata> {
  // A page's own openGraph replaces the whole one of the layout, also its picture.
  const images = (await parent).openGraph?.images;
  return { openGraph: { type: "website", title: "Make anything you can hear.", images } };
}

export default async function HomePage() {
  const download = await downloadForNewUsers();
  return (
    <Page className="home-page flex flex-col gap-[clamp(80px,10vw,144px)]">
      <StructuredData data={ABOUT_COMPOSER} />
      <Hero>
        <div id="download" className="flex flex-col gap-8">
          <div className="flex flex-col gap-5">
            <h1 className="hero-title">
              <span className="block">Make anything</span>{" "}
              <span className="block">you can hear.</span>
            </h1>
            <p className="max-w-[44ch] text-lg leading-[30px] text-pretty text-muted-foreground">
              Composer is the AI-native DAW for Mac. Start with an idea, a sample or a melody, and
              take it all the way to a finished song.
            </p>
          </div>
          {download ? (
            <DownloadForMac url={download} besideSend={<HearSongButton hasSongPages={songsAreOn()} />}>
              <FreeOfferLine className="text-sm" />
            </DownloadForMac>
          ) : (
            <EmailForm list="waitlist" />
          )}
        </div>
      </Hero>

      <DemoSongs hasSongPages={songsAreOn()} />

      <BandDemo />

      <section className="grid gap-x-8 gap-y-5 lg:grid-cols-2">
        <h2 className="section-title">What is Composer?</h2>
        <div className="flex flex-col items-start gap-6">
          <div className="flex flex-col gap-4 text-lg leading-[30px] text-pretty text-muted-foreground">
            <p>
              Composer is an AI-native DAW: the chat works in the same song you do. Ask for drums, a
              bass line or a whole song, and it lands on the timeline.
            </p>
            <p>
              Audio, MIDI, Splice sounds and your own VST3 plugins work together in one song. Edit any
              of it by hand, or ask again for just a few bars. It runs on your Mac, and the code is
              open.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="xl" render={<Link href={REPOSITORY_URL} />}>
              See the code
            </Button>
            <Button variant="ghost" size="xl" render={<Link href="/pricing" />}>
              Pricing
            </Button>
          </div>
          <ModelCompanies />
        </div>
      </section>

      <section id="features" className="flex flex-col gap-8">
        <h2 className="section-title">See what you can do</h2>
        <FeaturePicker
          features={[
            {
              title: "Change only the bars you pick",
              text: "The rest of the song stays exactly the same.",
              request: "Give bars 17–20 a new drum fill",
              picture: (
                <PanelPicture
                  dark={editDark}
                  light={editLight}
                  alt="A new drum fill in bars 17 to 20 of a song in Composer, and the chat saying that every other bar is as it was"
                />
              ),
            },
            {
              title: "Generate music with AI",
              text: "Ask for a part, a voice or a whole song. Credits cover Google Lyria, or add your own key for ElevenLabs or ACE Music.",
              request: "Make a dusty lo-fi beat at 80 BPM",
              picture: (
                <PanelPicture
                  dark={modelsDark}
                  light={modelsLight}
                  alt="The model menu in Composer’s chat, with ElevenLabs, Google Lyria and ACE Music under Music"
                />
              ),
            },
            {
              title: "Record and edit audio",
              text: "Record a take or drop in a file. Composer finds the tempo and key, and you can cut it, loop it or change its pitch.",
              request: "Add a bass line that follows my guitar",
              picture: (
                <PanelPicture
                  dark={vocalsDark}
                  light={vocalsLight}
                  alt="The end of an AI vocal in Composer’s audio editor, with its waveform and its lyrics"
                />
              ),
            },
            {
              title: "Write and play MIDI",
              text: "Draw notes in the piano roll, play them on a MIDI keyboard or your computer’s keys, or ask the chat.",
              request: "Write a simple MIDI bassline for the first chorus",
              picture: (
                <PanelPicture
                  dark={midiDark}
                  light={midiLight}
                  alt="Electric piano chords in Composer’s piano roll, under the song’s timeline"
                  keeps="start"
                />
              ),
            },
            {
              title: "Find sounds on Splice",
              text: "Search Splice inside Composer and drag a sound into your song. Downloads need a paid Splice plan.",
              request: "Find a dusty drum loop on Splice that fits my song",
              picture: (
                <PanelPicture
                  dark={spliceDark}
                  light={spliceLight}
                  alt="A search for a dusty drum loop on Splice, in the panel beside a song in Composer"
                  keeps="start"
                />
              ),
            },
            {
              title: "Use your VST3 plugins",
              text: "Play Serum, add Kickstart, or ask the chat to adjust them for you. Works with plugins made for Apple silicon.",
              request: "Make the Serum pad warmer",
              picture: (
                <PanelPicture
                  dark={pluginsDark}
                  light={pluginsLight}
                  alt="A pad played by Serum in Composer, with Kickstart 2 and an EQ after it, and the chat saying what it changed in both plugins"
                />
              ),
            },
            {
              title: "Mix and export",
              text: "Sixteen effects, from EQ to reverb. Turn the knobs or ask the chat, then export the song, its stems or MIDI.",
              request: "Duck the bass whenever the drums hit",
              picture: (
                <PanelPicture
                  dark={devicesDark}
                  light={devicesLight}
                  alt="Effects on a vocal in Composer: an EQ with the live sound behind its curve, a compressor and a delay"
                  keeps="start"
                />
              ),
            },
          ]}
        />
      </section>

      <LatestUpdates />

      {download ? (
        <Ending />
      ) : (
        <section
          id="waitlist"
          className="flex flex-col items-center gap-8 py-[clamp(24px,4vw,56px)]"
        >
          <h2 className="page-title text-center">Get early access.</h2>
          <EmailForm list="waitlist" />
        </section>
      )}
    </Page>
  );
}

/** A panel of the app that fills its frame. What doesn't fit is cut off. */
function PanelPicture({
  keeps = "end",
  ...picture
}: {
  alt: string;
  dark: StaticImageData;
  light: StaticImageData;
  /** The end of the panel that stays in view. */
  keeps?: "start" | "end";
}) {
  // A panel wider than the frame is drawn as tall as the frame, and so wider than it.
  const scale = Math.max(1, picture.dark.width / picture.dark.height / FRAME_RATIO);
  return (
    <AppPicture
      {...picture}
      className={keeps === "start" ? "object-left" : "object-right"}
      sizes={`(min-width: 1176px) ${Math.round(728 * scale)}px, (min-width: 1024px) ${Math.round(64 * scale)}vw, ${Math.round(150 * scale)}vw`}
    />
  );
}
