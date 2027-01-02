"use client";

import { ImagePlus } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { COVER_PICTURE_SIZE, SONG_COVER_NAMES, SONG_COVERS, type SongCover } from "@composer/cloud/song-covers";
import { SONG_TEXT_LIMITS } from "@composer/cloud/songs-contract";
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
import { shrinkPicture } from "@composer/ui/lib/shrink-picture";
import easyNow from "@composer/ui/song-covers/easy-now.jpg";
import lastLightOn from "@composer/ui/song-covers/last-light-on.jpg";
import longWayHome from "@composer/ui/song-covers/long-way-home.jpg";
import onlyLoud from "@composer/ui/song-covers/only-loud.jpg";
import rainCheck from "@composer/ui/song-covers/rain-check.jpg";
import stayTillSix from "@composer/ui/song-covers/stay-till-six.jpg";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import type { PublishDetails } from "@/hooks/useProjectExport";
import { toDataUrl } from "@/lib/agent/read-picture";
import { lyricsIn, musicCompaniesIn } from "@/lib/audio/song-details";

const COVERS: Record<SongCover, string> = {
  "long-way-home": longWayHome,
  "rain-check": rainCheck,
  "last-light-on": lastLightOn,
  "only-loud": onlyLoud,
  "easy-now": easyNow,
  "stay-till-six": stayTillSix,
};

/** For `pattern`: `required` alone takes spaces for a name. */
const NOT_BLANK = ".*\\S.*";

type Draft = Omit<PublishDetails, "hasRights"> & {
  hasRights: boolean;
  /** Their own picture stays beside ours when they pick one of those. */
  usesOwnCover: boolean;
};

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

  const change = (part: Partial<Draft>) => setTyped((current) => ({ ...current, ...part }));
  const ownCover = useOwnCover((coverPicture) => change({ coverPicture, usesOwnCover: true }));

  const publish = async (details: PublishDetails) => {
    ownCover.reset();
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
              usesOwnCover: false,
              isListed: true,
              hasRights: false,
              ...typed,
            }}
            ownCover={ownCover}
            onChange={change}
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
  ownCover,
  onChange,
  onPublish,
}: {
  draft: Draft;
  ownCover: OwnCover;
  onChange: (part: Partial<Draft>) => void;
  onPublish: (details: PublishDetails) => void;
}) {
  const rightsId = useId();
  const canPublish = draft.hasRights && !ownCover.isReading;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    // The button is off until then, but Return in a field also sends the form.
    if (!canPublish) return;
    const { usesOwnCover, coverPicture, ...details } = draft;
    onPublish({ ...details, coverPicture: usesOwnCover ? coverPicture : undefined, hasRights: true });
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
      <CoverField draft={draft} ownCover={ownCover} onChange={onChange} />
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
        <Button type="submit" size="sm" disabled={!canPublish} focusableWhenDisabled>
          Publish
        </Button>
      </div>
    </form>
  );
}

const OWN = "own";
const COVER_TILE =
  "aspect-square overflow-hidden rounded-lg outline-2 outline-offset-2 outline-transparent focus-visible:outline-ring data-checked:outline-primary";

/** A file as the JPEG that goes to the website, in base64. Null if it is no picture that we can open. */
async function readCover(file: File): Promise<string | null> {
  const picture = await shrinkPicture(file, COVER_PICTURE_SIZE);
  return picture && (await toDataUrl(picture)).split(",")[1];
}

/** Reads the picture that they pick for the cover, also while the window is closed. */
function useOwnCover(onRead: (coverPicture: string) => void) {
  const [problem, setProblem] = useState<string>();
  /** A picture that is still being read. A later choice takes its place. */
  const reading = useRef<File | null>(null);
  const [isReading, setIsReading] = useState(false);

  const settle = (nextProblem?: string) => {
    reading.current = null;
    setIsReading(false);
    setProblem(nextProblem);
  };

  const pick = async (file: File) => {
    reading.current = file;
    setIsReading(true);
    const coverPicture = await readCover(file).catch(() => null);
    if (reading.current !== file) return;
    settle(coverPicture ? undefined : `Couldn’t open “${file.name}”. Use a PNG, JPEG or WebP picture.`);
    if (coverPicture) onRead(coverPicture);
  };

  return { pick, reset: () => settle(), isReading, problem };
}
type OwnCover = ReturnType<typeof useOwnCover>;

/** One of our covers, or a picture of their own. */
function CoverField({
  draft,
  ownCover,
  onChange,
}: {
  draft: Draft;
  ownCover: OwnCover;
  onChange: (part: Partial<Draft>) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex h-6 items-center justify-between">
        <span className="text-xs font-medium">Cover</span>
        <Button type="button" variant="quiet" size="xs" className="-mr-2" onClick={() => inputRef.current?.click()}>
          <ImagePlus />
          {draft.coverPicture ? "Change your picture" : "Use your own picture"}
        </Button>
        <Input
          ref={inputRef}
          type="file"
          accept="image/*"
          hidden
          aria-label="Your own picture"
          onChange={({ currentTarget }) => {
            const [file] = currentTarget.files ?? [];
            if (file) void ownCover.pick(file);
            // Otherwise picking the same file again does nothing.
            currentTarget.value = "";
          }}
        />
      </div>
      <RadioGroup
        aria-label="Cover"
        className={draft.coverPicture ? "grid grid-cols-7 gap-2" : "grid grid-cols-6 gap-2"}
        value={draft.usesOwnCover ? OWN : draft.cover}
        onValueChange={(cover) => {
          ownCover.reset();
          if (cover === OWN) onChange({ usesOwnCover: true });
          else if (cover) onChange({ cover, usesOwnCover: false });
        }}
      >
        {draft.coverPicture && (
          <Radio value={OWN} aria-label="Your own picture" className={COVER_TILE}>
            <img src={`data:image/jpeg;base64,${draft.coverPicture}`} alt="" className="size-full object-cover" />
          </Radio>
        )}
        {SONG_COVERS.map((cover) => (
          <Radio key={cover} value={cover} aria-label={SONG_COVER_NAMES[cover]} className={COVER_TILE}>
            <img src={COVERS[cover]} alt="" className="size-full object-cover" />
          </Radio>
        ))}
      </RadioGroup>
      {ownCover.problem && (
        <p role="alert" className="text-xs text-danger">
          {ownCover.problem}
        </p>
      )}
    </div>
  );
}
