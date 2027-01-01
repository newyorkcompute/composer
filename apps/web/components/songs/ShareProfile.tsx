"use client";

import { Button } from "@composer/ui/components/button";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@composer/ui/components/dialog";

import { shortAddress } from "@/lib/songs/links";

import { ShareButton } from "./ShareButton";

/** Shows what a link to someone's page will look like, and copies it. */
export function ShareProfile({ name, address, preview }: { name: string; address: string; preview: string }) {
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" size="xl" />}>Share</DialogTrigger>
      <DialogBackdrop />
      <DialogContent className="w-[min(30rem,calc(100vw-2rem))] p-5 sm:p-6">
        <DialogTitle size="lg">Share this profile</DialogTitle>
        <DialogDescription size="lg">This is how the link looks in Messages and on X.</DialogDescription>
        <div className="mt-4 overflow-hidden rounded-xl border">
          {/* eslint-disable-next-line @next/next/no-img-element -- a picture that our server just drew */}
          <img src={preview} alt="" width={1200} height={630} className="h-auto w-full bg-muted" />
          <div className="bg-muted px-4 py-3">
            <p className="font-semibold wrap-break-word">{name} · Composer</p>
            <p className="text-sm text-muted-foreground">{new URL(address).host}</p>
          </div>
        </div>
        <p className="mt-4 truncate text-muted-foreground">{shortAddress(address)}</p>
        <div className="mt-4 flex justify-end gap-2">
          <DialogClose variant="ghost" size="xl">
            Done
          </DialogClose>
          <ShareButton />
        </div>
      </DialogContent>
    </Dialog>
  );
}
