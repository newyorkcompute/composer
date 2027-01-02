"use client";

import { useActionState, useId, useState } from "react";
import { SONG_COVER_NAMES, SONG_COVERS, type SongCover } from "@composer/cloud/song-covers";
import { Button } from "@composer/ui/components/button";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@composer/ui/components/dialog";
import { RadioChip, RadioChips } from "@composer/ui/components/radio-chips";
import Image from "next/image";

import { saveCover, type CoverState } from "@/app/(site)/songs/[id]/actions";
import { FormButton, Problem } from "@/components/form-controls";
import type { SongSummary } from "@/lib/songs/songs";

import { CoverPicture } from "./CoverPicture";
import { COVER_PICTURES } from "./covers";
import { useOwnPicture } from "./own-picture";
import { PictureInput } from "./PictureButtons";
import { submitTo } from "./submit-form";

type CoverOf = Pick<SongSummary, "id" | "cover" | "cover_picture">;

/** For the song's owner: a button that opens the window to change its cover. */
export function ChangeCover({ song }: { song: CoverOf }) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger render={<Button variant="outline" size="xl" />}>Change cover</DialogTrigger>
      <DialogBackdrop />
      <DialogContent className="max-h-[calc(100svh-2rem)] w-[min(30rem,calc(100vw-2rem))] overflow-y-auto p-5 sm:p-6">
        <DialogTitle size="lg">Change cover</DialogTitle>
        <CoverForm song={song} onDone={() => setIsOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

function CoverForm({ song, onDone }: { song: CoverOf; onDone: () => void }) {
  const picture = useOwnPicture("songCover", { address: song.cover_picture });
  // react-doctor-disable-next-line react-doctor/no-derived-useState -- a draft, which starts anew each time the window opens
  const [cover, setCover] = useState<SongCover>(song.cover);
  const problemId = useId();

  const [state, action, isPending] = useActionState(async (previous: CoverState, form: FormData) => {
    // Without a new picture, their own one is still there if it was.
    if (!picture.upload && (picture.address || (!song.cover_picture && cover === song.cover))) {
      onDone();
      return previous;
    }
    form.set("cover", picture.upload ?? cover);
    const next = await saveCover(song.id, previous, form).catch(
      (): CoverState => ({ status: "error", message: "The cover wasn’t saved. Check your connection and try again." }),
    );
    if (next.status === "saved") onDone();
    return next;
  }, { status: "idle" });

  return (
    <form onSubmit={submitTo(action)} className="mt-5 flex flex-col gap-5">
      <div className="flex flex-wrap items-end gap-4">
        <CoverPicture
          song={{ cover, cover_picture: picture.address }}
          sizes="176px"
          className="aspect-square w-44 rounded-xl border bg-muted object-cover"
        />
        <PictureInput
          label={picture.address ? "Upload another picture" : "Upload your own picture"}
          onPick={(file) => void picture.pick(file)}
        />
      </div>
      <div className="flex flex-col gap-2">
        <span className="font-medium">Or pick one of ours</span>
        <RadioChips
          aria-label="Or pick one of ours"
          className="grid grid-cols-6 gap-2"
          value={picture.address ? null : cover}
          onValueChange={(next) => {
            if (!next) return;
            setCover(next);
            picture.choose({ address: null });
          }}
        >
          {SONG_COVERS.map((name) => (
            <RadioChip
              key={name}
              value={name}
              aria-label={SONG_COVER_NAMES[name]}
              className="aspect-square h-auto cursor-pointer overflow-hidden border-0 px-0 outline-2 outline-solid outline-offset-2 outline-transparent focus-visible:outline-ring data-checked:outline-primary"
            >
              <Image src={COVER_PICTURES[name]} alt="" sizes="72px" className="size-full object-cover" />
            </RadioChip>
          ))}
        </RadioChips>
      </div>
      <Problem id={problemId}>{picture.problem ?? (state.status === "error" ? state.message : undefined)}</Problem>
      <div className="flex justify-end gap-2">
        <DialogClose variant="ghost" size="xl">
          Cancel
        </DialogClose>
        <FormButton primary disabled={isPending || picture.isShrinking} focusableWhenDisabled>
          {isPending ? (picture.upload ? "Checking picture…" : "Saving…") : "Save"}
        </FormButton>
      </div>
    </form>
  );
}
