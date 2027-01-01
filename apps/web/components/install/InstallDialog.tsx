"use client";

import { XIcon } from "lucide-react";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@composer/ui/components/dialog";
import { BlockedPicture, DragPicture, OpenAnywayPicture } from "@/components/install/InstallPictures";

/** What people do after downloading. macOS blocks the app at first, because Apple doesn't know our certificate. */
const STEPS = [
  {
    Picture: DragPicture,
    title: "Drag Composer to Applications",
    text: "Open the file you downloaded, then drag the icon into the folder.",
  },
  {
    Picture: BlockedPicture,
    title: "Open Composer, then click Done",
    text: "It’s in your Applications folder. macOS blocks it the first time.",
  },
  {
    Picture: OpenAnywayPicture,
    title: "Click Open Anyway",
    text: "Go to System Settings, then Privacy & Security, and scroll down. Confirm with your Mac’s password.",
  },
];

export function InstallDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop />
      <DialogContent className="w-[min(60rem,calc(100vw-2rem))] p-5 sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <div>
            <DialogTitle size="lg">Install Composer</DialogTitle>
            <DialogDescription className="mt-1.5 text-base">
              Three steps once it’s downloaded. You only do this once.
            </DialogDescription>
          </div>
          <DialogClose variant="ghost" size="icon-lg" aria-label="Close" className="-mt-1 -mr-2 rounded-full max-sm:size-11">
            <XIcon />
          </DialogClose>
        </div>
        <ol className="mt-6 grid gap-x-5 gap-y-8 md:grid-cols-3">
          {STEPS.map(({ Picture, title, text }, index) => (
            <li key={title} className="flex flex-col gap-4">
              <div className="flex justify-center rounded-xl bg-(--color-web-page) p-5">
                <Picture />
              </div>
              <div className="flex gap-3">
                <span
                  aria-hidden
                  className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-medium text-primary-foreground tabular-nums"
                >
                  {index + 1}
                </span>
                <div>
                  <h3 className="font-medium">{title}</h3>
                  <p className="mt-1 text-sm text-pretty text-muted-foreground">{text}</p>
                </div>
              </div>
            </li>
          ))}
        </ol>
        <div className="mt-8 flex flex-col gap-1 border-t border-border pt-5 text-sm text-pretty text-muted-foreground">
          <p>
            macOS blocks Composer because Apple hasn’t checked it yet. We’re working on our developer
            account, so this gets easier soon.
          </p>
          <p>Composer needs an Apple chip (M1 or later) and macOS 13 or later.</p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
