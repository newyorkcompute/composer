"use client";

import { useActionState, useId, useRef, useState } from "react";
import { Avatar } from "@composer/ui/components/avatar";
import { Button, buttonVariants } from "@composer/ui/components/button";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@composer/ui/components/dialog";
import { Field, FieldLabel } from "@composer/ui/components/field";
import { RadioChip, RadioChips } from "@composer/ui/components/radio-chips";
import { Textarea } from "@composer/ui/components/textarea";
import Image from "next/image";

import { saveProfile, type ProfileState } from "@/app/(site)/people/[handle]/actions";
import { FormButton, Problem, TextField } from "@/components/form-controls";
import {
  PROFILE_COVERS,
  PROFILE_TEXT_LIMITS,
  type PictureKind,
  type ProfileCover as CoverName,
} from "@/lib/songs/profile-settings";
import type { Profile } from "@/lib/songs/profiles";

import { PROFILE_COVER_PICTURES } from "./profile-covers";
import { ProfileCover } from "./ProfileCover";
import { shrinkPicture } from "./shrink-picture";
import { submitTo } from "./submit-form";

interface EditableProfile {
  profile: Profile;
  songs: { id: string; title: string }[];
}

/** A button that opens the window to change one's own page. */
export function EditProfile({
  profile,
  songs,
  primary = false,
}: EditableProfile & { primary?: boolean }) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger render={<Button variant={primary ? "default" : "outline"} size="xl" />}>Edit profile</DialogTrigger>
      <DialogBackdrop />
      <DialogContent className="max-h-[calc(100svh-2rem)] w-[min(38rem,calc(100vw-2rem))] overflow-y-auto p-5 sm:p-6">
        <DialogTitle size="lg">Edit profile</DialogTitle>
        <ProfileForm profile={profile} songs={songs} onSaved={() => setIsOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

/** A picture on the page now, one that was just picked, or none. */
interface PictureChoice {
  address: string | null;
  upload?: File;
}

function ProfileForm({ profile, songs, onSaved }: EditableProfile & { onSaved: () => void }) {
  const [picture, setPicture] = useState<PictureChoice>({ address: profile.picture });
  const [coverPicture, setCoverPicture] = useState<PictureChoice>({ address: profile.coverPicture });
  // react-doctor-disable-next-line react-doctor/no-derived-useState -- a draft, which starts anew each time the window opens
  const [cover, setCover] = useState<CoverName>(profile.cover);
  const [pinnedSong, setPinnedSong] = useState(profile.pinnedSong ?? "");
  const [pictureProblem, setPictureProblem] = useState<string>();
  /** Pictures that are still being shrunk. A later choice takes their place. */
  const shrinking = useRef<Record<PictureKind, File | null>>({ picture: null, cover: null });
  const [isShrinking, setIsShrinking] = useState(false);
  const problemId = useId();
  const pictureProblemId = useId();

  const [state, action, isPending] = useActionState(async (previous: ProfileState, form: FormData) => {
    form.set("cover", cover);
    form.set("pinnedSong", pinnedSong);
    form.set("keepsPicture", String(picture.address !== null));
    form.set("keepsCoverPicture", String(coverPicture.address !== null));
    if (picture.upload) form.set("picture", picture.upload);
    if (coverPicture.upload) form.set("coverPicture", coverPicture.upload);
    const next = await saveProfile(previous, form).catch(
      (): ProfileState => ({ status: "error", message: "Your changes weren’t saved. Check your connection and try again." }),
    );
    if (next.status === "saved") onSaved();
    return next;
  }, { status: "idle" });

  /** Ends the shrinking of a picture, because it is done or no longer wanted. */
  function choose(kind: PictureKind, choice: PictureChoice | null) {
    shrinking.current[kind] = null;
    setIsShrinking(Object.values(shrinking.current).some((file) => file !== null));
    if (choice) (kind === "picture" ? setPicture : setCoverPicture)(choice);
  }

  async function pick(file: File, kind: PictureKind) {
    shrinking.current[kind] = file;
    setIsShrinking(true);
    const upload = await shrinkPicture(file, kind).catch(() => null);
    if (shrinking.current[kind] !== file) return;
    choose(kind, upload && { address: URL.createObjectURL(upload), upload });
    setPictureProblem(upload ? undefined : "We couldn’t open that picture. Try a JPEG or PNG.");
  }

  return (
    <form onSubmit={submitTo(action)} className="mt-5 flex flex-col gap-5">
      <div>
        <ProfileCover cover={cover} ownPicture={coverPicture.address} sizes="560px" className="h-33 rounded-xl" />
        <div className="relative -mt-9 flex items-end gap-3.5 ps-4">
          <Avatar
            name={profile.name}
            picture={picture.address}
            className="size-21 text-3xl ring-4 ring-(--popover)"
          />
          <div className="flex flex-wrap gap-1.5">
            <PictureInput label="Upload picture" onPick={(file) => void pick(file, "picture")} />
            <PictureInput label="Upload cover" onPick={(file) => void pick(file, "cover")} />
            {picture.address && (
              <Button variant="quiet" size="sm" onClick={() => choose("picture", { address: null })}>
                Remove picture
              </Button>
            )}
          </div>
        </div>
        <RadioChips
          aria-label="Or pick one of our covers"
          className="mt-3.5 grid grid-cols-4 gap-2"
          value={coverPicture.address ? null : cover}
          onValueChange={(next) => {
            if (!next) return;
            setCover(next);
            choose("cover", { address: null });
          }}
        >
          {PROFILE_COVERS.map((name) => (
            <RadioChip
              key={name}
              value={name}
              aria-label={PROFILE_COVER_PICTURES[name].name}
              className="h-11 cursor-pointer overflow-hidden border-0 px-0 outline-2 outline-solid outline-offset-2 outline-transparent focus-visible:outline-ring data-checked:outline-primary"
            >
              <Image src={PROFILE_COVER_PICTURES[name].picture} alt="" sizes="140px" className="size-full object-cover" />
            </RadioChip>
          ))}
        </RadioChips>
        <Problem id={pictureProblemId}>{pictureProblem}</Problem>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Name" name="name" defaultValue={profile.name} maxLength={60} required />
        <TextField label="City" name="city" defaultValue={profile.city} maxLength={PROFILE_TEXT_LIMITS.city} placeholder="Optional" />
      </div>
      <Field>
        <FieldLabel className="text-base">About you</FieldLabel>
        <Textarea
          name="bio"
          defaultValue={profile.bio}
          maxLength={PROFILE_TEXT_LIMITS.bio}
          className="min-h-20 text-base md:text-base"
        />
      </Field>
      <Field>
        <FieldLabel className="text-base">Links, one on each line</FieldLabel>
        <Textarea
          name="links"
          defaultValue={profile.links.join("\n")}
          placeholder="instagram.com/you"
          inputMode="url"
          autoCapitalize="none"
          spellCheck={false}
          className="min-h-16 text-base md:text-base"
        />
      </Field>
      {songs.length > 1 && (
        <div className="flex flex-col gap-2">
          <span className="font-medium">Song to show first</span>
          <RadioChips aria-label="Song to show first" value={pinnedSong} onValueChange={(id) => setPinnedSong(id ?? "")}>
            <RadioChip value="" className="h-9 text-sm">
              Newest
            </RadioChip>
            {songs.map((song) => (
              <RadioChip key={song.id} value={song.id} className="h-9 max-w-full text-sm">
                <span className="truncate">{song.title}</span>
              </RadioChip>
            ))}
          </RadioChips>
        </div>
      )}
      <Problem id={problemId}>{state.status === "error" ? state.message : undefined}</Problem>
      <div className="flex justify-end gap-2">
        <DialogClose variant="ghost" size="xl">
          Cancel
        </DialogClose>
        <FormButton primary disabled={isPending || isShrinking} focusableWhenDisabled>
          {isPending ? (picture.upload || coverPicture.upload ? "Checking picture…" : "Saving…") : "Save"}
        </FormButton>
      </div>
    </form>
  );
}

function PictureInput({ label, onPick }: { label: string; onPick: (file: File) => void }) {
  return (
    <span
      data-slot="button"
      data-variant="outline"
      className={`relative overflow-hidden has-focus-visible:ring-2 has-focus-visible:ring-ring ${buttonVariants({ variant: "outline", size: "sm" })}`}
    >
      <span aria-hidden>{label}</span>
      {/* eslint-disable-next-line no-restricted-syntax -- invisible, on top of what looks like a button */}
      <input
        type="file"
        aria-label={label}
        accept="image/*"
        className="absolute inset-0 cursor-pointer opacity-0"
        onChange={(event) => {
          const [file] = event.target.files ?? [];
          if (file) onPick(file);
          // So that picking the same file again counts.
          event.target.value = "";
        }}
      />
    </span>
  );
}
