"use client";

import { useActionState, useId, useState } from "react";
import { Avatar } from "@composer/ui/components/avatar";
import { Button } from "@composer/ui/components/button";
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

import { saveProfile, type ProfileState } from "@/app/(site)/[handle]/actions";
import { FormButton, Problem, TextField } from "@/components/form-controls";
import {
  PROFILE_COVERS,
  PROFILE_TEXT_LIMITS,
  type ProfileCover as CoverName,
} from "@/lib/songs/profile-settings";
import type { Profile } from "@/lib/songs/profiles";

import { addressesOf, useLinkDrafts } from "./link-drafts";
import { LinkFields } from "./LinkFields";
import { setPictureIn, useOwnPicture } from "./own-picture";
import { PictureButtons, PictureInput } from "./PictureButtons";
import { PROFILE_COVER_PICTURES } from "./profile-covers";
import { ProfileCover } from "./ProfileCover";
import { submitTo } from "./submit-form";

interface EditableProfile {
  profile: Profile;
  songs: { id: string; title: string }[];
  /** The one from their Google account, which they can choose for their page. */
  googlePicture?: string;
}

/** A button that opens the window to change one's own page. */
export function EditProfile({
  profile,
  songs,
  googlePicture,
  primary = false,
}: EditableProfile & { primary?: boolean }) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger render={<Button variant={primary ? "default" : "outline"} size="xl" />}>Edit profile</DialogTrigger>
      <DialogBackdrop />
      <DialogContent className="max-h-[calc(100svh-2rem)] w-[min(38rem,calc(100vw-2rem))] overflow-y-auto p-5 sm:p-6">
        <DialogTitle size="lg">Edit profile</DialogTitle>
        <ProfileForm
          profile={profile}
          songs={songs}
          googlePicture={googlePicture}
          onSaved={() => setIsOpen(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

function ProfileForm({ profile, songs, googlePicture, onSaved }: EditableProfile & { onSaved: () => void }) {
  const picture = useOwnPicture("picture", { address: profile.picture });
  const coverPicture = useOwnPicture("cover", { address: profile.coverPicture });
  const links = useLinkDrafts(profile.links);
  // react-doctor-disable-next-line react-doctor/no-derived-useState -- a draft, which starts anew each time the window opens
  const [cover, setCover] = useState<CoverName>(profile.cover);
  const [pinnedSong, setPinnedSong] = useState(profile.pinnedSong ?? "");
  const problemId = useId();
  const pictureProblemId = useId();

  const [state, action, isPending] = useActionState(async (previous: ProfileState, form: FormData) => {
    form.set("cover", cover);
    form.set("pinnedSong", pinnedSong);
    form.set("keepsPicture", String(picture.address !== null));
    form.set("keepsCoverPicture", String(coverPicture.address !== null));
    form.set("links", addressesOf(links.drafts).join("\n"));
    setPictureIn(form, picture);
    if (coverPicture.upload) form.set("coverPicture", coverPicture.upload);
    const next = await saveProfile(previous, form).catch(
      (): ProfileState => ({ status: "error", message: "Your changes weren’t saved. Check your connection and try again." }),
    );
    if (next.status === "saved") onSaved();
    return next;
  }, { status: "idle" });

  return (
    <form onSubmit={submitTo(action)} className="mt-5 flex flex-col gap-5">
      <div>
        <ProfileCover cover={cover} ownPicture={coverPicture.address} sizes="560px" className="h-33 rounded-xl" />
        <div className="relative -mt-9 flex items-start gap-3.5 ps-4">
          <Avatar
            name={profile.name}
            picture={picture.address}
            className="size-21 text-3xl ring-4 ring-(--popover)"
          />
          {/* Below the cover, however many lines the buttons take. */}
          <div className="mt-11 flex flex-wrap gap-1.5">
            <PictureButtons picture={picture} googlePicture={googlePicture} />
            <PictureInput label="Upload cover" onPick={(file) => void coverPicture.pick(file)} />
          </div>
        </div>
        <RadioChips
          aria-label="Or pick one of our covers"
          className="mt-3.5 grid grid-cols-4 gap-2"
          value={coverPicture.address ? null : cover}
          onValueChange={(next) => {
            if (!next) return;
            setCover(next);
            coverPicture.choose({ address: null });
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
        <Problem id={pictureProblemId}>{picture.problem ?? coverPicture.problem}</Problem>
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
      <LinkFields {...links} />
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
        <FormButton primary disabled={isPending || picture.isShrinking || coverPicture.isShrinking} focusableWhenDisabled>
          {isPending ? (picture.isNew || coverPicture.isNew ? "Checking picture…" : "Saving…") : "Save"}
        </FormButton>
      </div>
    </form>
  );
}
