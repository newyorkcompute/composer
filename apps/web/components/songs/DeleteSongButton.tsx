"use client";

import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@composer/ui/components/alert-dialog";
import { Button } from "@composer/ui/components/button";

import { removeSong } from "@/app/(site)/songs/[id]/actions";
import { ActionButton } from "@/components/ActionButton";

import { usePlayer } from "./Player";

export function DeleteSongButton({ songId }: { songId: string }) {
  const { remove } = usePlayer();
  return (
    <AlertDialog>
      <AlertDialogTrigger render={<Button variant="danger-quiet" size="xl" />}>Delete song</AlertDialogTrigger>
      <AlertDialogBackdrop />
      <AlertDialogContent>
        <AlertDialogTitle className="text-lg">Delete this song from the website?</AlertDialogTitle>
        <AlertDialogDescription className="text-sm">
          Its page, likes and comments are gone for good. The project on your Mac stays.
        </AlertDialogDescription>
        <div className="mt-5 flex justify-end gap-2">
          <AlertDialogClose render={<Button variant="ghost" size="xl" />}>Keep it</AlertDialogClose>
          <ActionButton
            variant="destructive"
            size="xl"
            action={() => {
              remove(songId);
              return removeSong(songId);
            }}
          >
            Delete song
          </ActionButton>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
