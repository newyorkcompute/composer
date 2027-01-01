"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import { SONG_COVERS, SONG_TEXT_LIMITS, type SongCover } from "@composer/cloud/songs-contract";
import type { Project } from "@composer/song";
import { Button } from "@composer/ui/components/button";
import { Checkbox } from "@composer/ui/components/checkbox";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@composer/ui/components/dialog";
import { Field, FieldHint, FieldLabel } from "@composer/ui/components/field";
import { Input } from "@composer/ui/components/input";
import { RadioChip, RadioChips } from "@composer/ui/components/radio-chips";
import { Textarea } from "@composer/ui/components/textarea";
import easyNow from "@composer/ui/song-covers/easy-now.jpg";
import lastLightOn from "@composer/ui/song-covers/last-light-on.jpg";
import longWayHome from "@composer/ui/song-covers/long-way-home.jpg";
import onlyLoud from "@composer/ui/song-covers/only-loud.jpg";
import rainCheck from "@composer/ui/song-covers/rain-check.jpg";
import stayTillSix from "@composer/ui/song-covers/stay-till-six.jpg";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import type { PublishDetails } from "@/hooks/useProjectExport";
import { lyricsIn, musicCompaniesIn } from "@/lib/audio/song-details";

const COVERS: Record<SongCover, { picture: string; name: string }> = {
  "long-way-home": { picture: longWayHome, name: "Street lights at dusk" },
  "rain-check": { picture: rainCheck, name: "Mug at a rainy window" },
  "last-light-on": { picture: lastLightOn, name: "Lamp on a pier at night" },
  "only-loud": { picture: onlyLoud, name: "Van by the sea" },
  "easy-now": { picture: easyNow, name: "Palm shadow on orange" },
  "stay-till-six": { picture: stayTillSix, name: "Chair on red" },
};

/** For `pattern`: `required` alone takes spaces for a name. */
const NOT_BLANK = ".*\\S.*";

type Draft = Omit<PublishDetails, "hasRights"> & { hasRights: boolean };

interface PublishSongDialogProps {
  project: Project;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Whether the song is on the website now. */
  onPublish: (details: PublishDetails) => Promise<boolean>;
}

/** Keeps what was typed while it is closed, until the song is published. */
export function PublishSongDialog({ project, open, onOpenChange, onPublish }: PublishSongDialogProps) {
  const [typed, setTyped] = useState<Partial<Draft>>({});
  const [accountName, setAccountName] = useState("");

  useEffect(() => {
    if (!open) return;
    void window.composer.account.getStatus().then(({ name }) => setAccountName(name ?? ""));
  }, [open]);

  const publish = async (details: PublishDetails) => {
    onOpenChange(false);
    if (await onPublish(details)) setTyped({});
  };

  const obstacle = obstacleIn(project);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop />
      <DialogContent className="max-h-[calc(100vh-2rem)] w-[min(30rem,calc(100vw-2rem))] overflow-y-auto">
        {obstacle ? (
          <NotYet {...obstacle} />
        ) : (
          <PublishForm
            draft={{
              artistName: accountName.slice(0, SONG_TEXT_LIMITS.artistName),
              title: project.name.slice(0, SONG_TEXT_LIMITS.title),
              genre: "",
              description: "",
              lyrics: lyricsIn(project).slice(0, SONG_TEXT_LIMITS.lyrics),
              cover: "long-way-home",
              isListed: true,
              hasRights: false,
              ...typed,
            }}
            onChange={(part) => setTyped((current) => ({ ...current, ...part }))}
            onPublish={(details) => void publish(details)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

interface Obstacle {
  title: string;
  reason: string;
}

/** Why the song can't go online as it is, or null. */
function obstacleIn(project: Project): Obstacle | null {
  if (project.tracks.every(({ clips }) => clips.length === 0)) {
    return { title: "There is nothing to publish yet", reason: "Add a clip to a track first." };
  }
  if (musicCompaniesIn(project).includes("elevenlabs")) {
    return {
      title: "This song can’t be published yet",
      reason:
        "It has music made with ElevenLabs, whose terms don’t allow it on song pages yet. You can still export it.",
    };
  }
  return null;
}

function NotYet({ title, reason }: Obstacle) {
  return (
    <div className="flex flex-col gap-4 p-5">
      <div>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{reason}</DialogDescription>
      </div>
      <DialogClose variant="outline" size="sm" className="self-end">
        Close
      </DialogClose>
    </div>
  );
}

function PublishForm({
  draft,
  onChange,
  onPublish,
}: {
  draft: Draft;
  onChange: (part: Partial<Draft>) => void;
  onPublish: (details: PublishDetails) => void;
}) {
  const rightsId = useId();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    // The button stays off until this is ticked, but Return in a field also sends the form.
    if (draft.hasRights) onPublish({ ...draft, hasRights: true });
  };

  return (
    <form className="flex flex-col gap-4 p-5" onSubmit={submit}>
      <div>
        <DialogTitle>Publish song</DialogTitle>
        <DialogDescription>
          It gets a page on Composer’s website, where people can play it, like it and comment. Only the finished mix goes
          online, not your tracks.
        </DialogDescription>
      </div>
      <Field>
        <FieldLabel>Title</FieldLabel>
        <Input
          required
          pattern={NOT_BLANK}
          maxLength={SONG_TEXT_LIMITS.title}
          value={draft.title}
          onChange={(event) => onChange({ title: event.target.value })}
        />
      </Field>
      <Field>
        <FieldLabel>Your name, as others will see it</FieldLabel>
        <Input
          required
          pattern={NOT_BLANK}
          maxLength={SONG_TEXT_LIMITS.artistName}
          value={draft.artistName}
          onChange={(event) => onChange({ artistName: event.target.value })}
        />
        <FieldHint>Used the first time you publish. After that, change it on your page.</FieldHint>
      </Field>
      <Field>
        <FieldLabel>
          Genre <span className="font-normal text-muted-foreground">(optional)</span>
        </FieldLabel>
        <Input
          maxLength={SONG_TEXT_LIMITS.genre}
          placeholder="House"
          value={draft.genre}
          onChange={(event) => onChange({ genre: event.target.value })}
        />
      </Field>
      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-medium">Cover</span>
        <RadioGroup
          aria-label="Cover"
          className="grid grid-cols-6 gap-2"
          value={draft.cover}
          onValueChange={(cover) => cover && onChange({ cover })}
        >
          {SONG_COVERS.map((cover) => (
            <Radio
              key={cover}
              value={cover}
              aria-label={COVERS[cover].name}
              className="aspect-square overflow-hidden rounded-lg outline-2 outline-offset-2 outline-transparent focus-visible:outline-ring data-checked:outline-primary"
            >
              <img src={COVERS[cover].picture} alt="" className="size-full object-cover" />
            </Radio>
          ))}
        </RadioGroup>
      </div>
      <Field>
        <FieldLabel>
          About the song <span className="font-normal text-muted-foreground">(optional)</span>
        </FieldLabel>
        <Textarea
          className="min-h-14 resize-none"
          maxLength={SONG_TEXT_LIMITS.description}
          value={draft.description}
          onChange={(event) => onChange({ description: event.target.value })}
        />
      </Field>
      <Field>
        <FieldLabel>
          Lyrics <span className="font-normal text-muted-foreground">(optional)</span>
        </FieldLabel>
        <Textarea
          className="max-h-40 min-h-14 resize-none"
          maxLength={SONG_TEXT_LIMITS.lyrics}
          value={draft.lyrics}
          onChange={(event) => onChange({ lyrics: event.target.value })}
        />
      </Field>
      <RadioChips
        aria-label="Who can find it?"
        value={draft.isListed ? "everyone" : "link"}
        onValueChange={(who) => onChange({ isListed: who === "everyone" })}
      >
        <RadioChip value="everyone">Show on my page</RadioChip>
        <RadioChip value="link">Only people with the link</RadioChip>
      </RadioChips>
      <div className="flex items-start gap-2 text-xs">
        <Checkbox
          id={rightsId}
          className="mt-px"
          checked={draft.hasRights}
          onCheckedChange={(hasRights) => onChange({ hasRights })}
        />
        <label htmlFor={rightsId}>I made this song, or I’m allowed to publish everything in it.</label>
      </div>
      <p className="text-xs text-muted-foreground">
        By publishing, you agree to the{" "}
        <Button
          type="button"
          variant="link"
          size="chip"
          className="-mx-2 inline"
          onClick={() => void window.composer.account.openPage("terms")}
        >
          <span className="underline underline-offset-4">Terms</span>
        </Button>
        .
      </p>
      <div className="flex justify-end gap-2">
        <DialogClose variant="ghost" size="sm">
          Cancel
        </DialogClose>
        <Button type="submit" size="sm" disabled={!draft.hasRights} focusableWhenDisabled>
          Publish
        </Button>
      </div>
    </form>
  );
}
