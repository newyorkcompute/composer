"use client";

import { ChevronRight, ImagePlus } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { COVER_PICTURE_SIZE, SONG_COVER_NAMES, SONG_COVERS, type SongCover } from "@composer/cloud/song-covers";
import { SONG_TEXT_LIMITS } from "@composer/cloud/songs-contract";
import { Button } from "@composer/ui/components/button";
import { DialogClose, DialogDescription, DialogTitle } from "@composer/ui/components/dialog";
import { Field, FieldHint, FieldLabel } from "@composer/ui/components/field";
import { Input } from "@composer/ui/components/input";
import { Textarea } from "@composer/ui/components/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@composer/ui/components/tooltip";
import { shrinkPicture } from "@composer/ui/lib/shrink-picture";
import easyNow from "@composer/ui/song-covers/easy-now.jpg";
import lastLightOn from "@composer/ui/song-covers/last-light-on.jpg";
import longWayHome from "@composer/ui/song-covers/long-way-home.jpg";
import onlyLoud from "@composer/ui/song-covers/only-loud.jpg";
import rainCheck from "@composer/ui/song-covers/rain-check.jpg";
import stayTillSix from "@composer/ui/song-covers/stay-till-six.jpg";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import type { PublishDetails } from "@/hooks/useProjectExport";
import { toDataUrl } from "@/lib/agent/read-picture";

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

export type PublishDraft = Omit<PublishDetails, "hasRights"> & {
  /** Their own picture stays beside ours when they pick one of those. */
  usesOwnCover: boolean;
};

/** The address of the picture that the song gets. */
export function coverSource({ usesOwnCover, coverPicture, cover }: PublishDraft): string {
  return usesOwnCover && coverPicture ? `data:image/jpeg;base64,${coverPicture}` : COVERS[cover];
}

interface PublishSongFormProps {
  draft: PublishDraft;
  /** Their songs carry the name on their page, so there is none to ask for. */
  hasProfile: boolean;
  ownCover: OwnCover;
  /** Why the last try failed. */
  problem: string | null;
  onChange: (part: Partial<PublishDraft>) => void;
  onPublish: (details: PublishDetails) => void;
}

export function PublishSongForm({ draft, hasProfile, ownCover, problem, onChange, onPublish }: PublishSongFormProps) {
  const submit = (event: FormEvent) => {
    event.preventDefault();
    // The button is off until then, but Return in a field also sends the form.
    if (ownCover.isReading) return;
    const { usesOwnCover, coverPicture, ...details } = draft;
    // The line beside the button says so.
    onPublish({ ...details, coverPicture: usesOwnCover ? coverPicture : undefined, hasRights: true });
  };

  return (
    <form onSubmit={submit}>
      <div className="flex flex-col gap-4 p-5">
        <div>
          <DialogTitle>Publish song</DialogTitle>
          <DialogDescription>
            It gets its own page. Only the finished mix goes online, not your tracks.
          </DialogDescription>
        </div>
        <div className="flex gap-4">
          <img src={coverSource(draft)} alt="" className="size-36 shrink-0 rounded-lg object-cover" />
          <div className="flex min-w-0 flex-1 flex-col gap-3">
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
            {hasProfile ? (
              <p className="truncate text-sm text-muted-foreground">
                By <span className="text-foreground">{draft.artistName}</span>
              </p>
            ) : (
              <Field>
                <FieldLabel>Your name</FieldLabel>
                <Input
                  required
                  pattern={NOT_BLANK}
                  maxLength={SONG_TEXT_LIMITS.artistName}
                  value={draft.artistName}
                  onChange={(event) => onChange({ artistName: event.target.value })}
                />
                <FieldHint>After your first song, change it on your page.</FieldHint>
              </Field>
            )}
          </div>
        </div>
        <CoverField draft={draft} ownCover={ownCover} onChange={onChange} />
        <RadioGroup
          aria-label="Who can find it?"
          className="grid grid-cols-2 gap-0.5 rounded-lg bg-well p-0.5"
          value={draft.isListed ? "everyone" : "link"}
          onValueChange={(who) => onChange({ isListed: who === "everyone" })}
        >
          <Radio value="everyone" className={SEGMENT}>
            Show on my page
          </Radio>
          <Radio value="link" className={SEGMENT}>
            Only people with the link
          </Radio>
        </RadioGroup>
        <MoreFields draft={draft} onChange={onChange} />
      </div>
      <div className="sticky bottom-0 flex flex-col gap-3 border-t border-border bg-(--surface-floating) px-5 py-3.5">
        {problem && (
          <p role="alert" className="text-xs text-danger">
            {problem}
          </p>
        )}
        <div className="flex items-center gap-2">
          <p className="mr-2 flex-1 text-xs text-muted-foreground">
            By publishing, you confirm that you may publish everything in this song, and agree to the{" "}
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
          <DialogClose variant="ghost" size="sm">
            Cancel
          </DialogClose>
          <Button type="submit" size="sm" disabled={ownCover.isReading} focusableWhenDisabled>
            Publish
          </Button>
        </div>
      </div>
    </form>
  );
}

const SEGMENT =
  "flex h-7 items-center justify-center rounded-md px-2 text-xs font-medium text-muted-foreground outline-none not-data-checked:hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 data-checked:bg-foreground/15 data-checked:text-foreground";

/** What most people skip. It says when the song brought lyrics along, so that nobody publishes them unseen. */
function MoreFields({ draft, onChange }: Pick<PublishSongFormProps, "draft" | "onChange">) {
  return (
    <Collapsible>
      <CollapsibleTrigger className="group/more flex items-center gap-1.5 rounded-sm text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
        <ChevronRight
          size={14}
          aria-hidden
          className="text-muted-foreground transition-transform duration-150 ease-(--ease-out) group-aria-expanded/more:rotate-90"
        />
        Genre, story and lyrics{" "}
        <span className="font-normal text-muted-foreground">
          {draft.lyrics ? "(with the song’s lyrics)" : "(optional)"}
        </span>
      </CollapsibleTrigger>
      <CollapsiblePanel keepMounted>
        <div className="flex flex-col gap-3 pt-3">
          <Field>
            <FieldLabel>Genre</FieldLabel>
            <Input
              maxLength={SONG_TEXT_LIMITS.genre}
              placeholder="House"
              value={draft.genre}
              onChange={(event) => onChange({ genre: event.target.value })}
            />
          </Field>
          <Field>
            <FieldLabel>About the song</FieldLabel>
            <Textarea
              className="min-h-14 resize-none"
              maxLength={SONG_TEXT_LIMITS.description}
              value={draft.description}
              onChange={(event) => onChange({ description: event.target.value })}
            />
          </Field>
          <Field>
            <FieldLabel>Lyrics</FieldLabel>
            <Textarea
              className="max-h-40 min-h-14 resize-none"
              maxLength={SONG_TEXT_LIMITS.lyrics}
              value={draft.lyrics}
              onChange={(event) => onChange({ lyrics: event.target.value })}
            />
          </Field>
        </div>
      </CollapsiblePanel>
    </Collapsible>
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
export function useOwnCover(onRead: (coverPicture: string) => void) {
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
export type OwnCover = ReturnType<typeof useOwnCover>;

/** One of our covers, or a picture of their own. */
function CoverField({ draft, ownCover, onChange }: Pick<PublishSongFormProps, "draft" | "ownCover" | "onChange">) {
  const inputRef = useRef<HTMLInputElement>(null);
  const pickLabel = draft.coverPicture ? "Change your picture" : "Use your own picture";

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex gap-2">
        <RadioGroup
          aria-label="Cover"
          className="grid flex-1 auto-cols-fr grid-flow-col gap-2"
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
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                variant="outline"
                aria-label={pickLabel}
                className="h-auto w-12"
                onClick={() => inputRef.current?.click()}
              />
            }
          >
            <ImagePlus />
          </TooltipTrigger>
          <TooltipContent>{pickLabel}</TooltipContent>
        </Tooltip>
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
      {ownCover.problem && (
        <p role="alert" className="text-xs text-danger">
          {ownCover.problem}
        </p>
      )}
    </div>
  );
}
