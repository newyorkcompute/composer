"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@composer/ui/components/button";
import { DialogClose, DialogDescription, DialogTitle } from "@composer/ui/components/dialog";
import { GoogleButton } from "@composer/ui/components/google-button";
import { Input } from "@composer/ui/components/input";
import googleLogo from "@composer/ui/google-logo.svg";
import { Progress, ProgressIndicator, ProgressTrack } from "@ui-sdk/react/progress";
import type { SongPlace } from "../../../shared/ipc";
import { FINISH_SIGN_IN, type useComposerSignIn } from "@/hooks/useComposerSignIn";
import type { ExportProgress } from "@/hooks/useProjectExport";

/* What the window for publishing shows before and after its form. */

/** How much of the bar mixing takes. Making the MP3 takes the rest, and an upload can't say how far it is. */
const MIXING_SHARE = 0.7;

/** From 0 to 1, or null while nobody can tell. */
function shareDone(progress: ExportProgress | null): number | null {
  if (!progress) return 0;
  switch (progress.phase) {
    case "loading":
      return 0;
    case "rendering":
      return progress.progress * MIXING_SHARE;
    case "encoding":
      return MIXING_SHARE + progress.progress * (1 - MIXING_SHARE);
    case "publishing":
      return null;
  }
}

export interface PublishedSong {
  url: string;
  title: string;
  isListed: boolean;
  /** The address of its picture. */
  cover: string;
  /** What the song left out. */
  note: string | null;
}

export function PublishNotYet({ title, reason }: { title: string; reason: string }) {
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

export function PublishSignIn({ isWaiting, error, signIn }: ReturnType<typeof useComposerSignIn>) {
  return (
    <div className="flex flex-col gap-4 p-5">
      <div aria-live="polite">
        <DialogTitle>Sign in to publish your song</DialogTitle>
        <DialogDescription>
          {isWaiting
            ? FINISH_SIGN_IN
            : "It gets its own page on heycomposer.com that you can share. Publishing is free."}
        </DialogDescription>
      </div>
      {error && (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <DialogClose variant="ghost">Not now</DialogClose>
        {isWaiting ? (
          <Button type="button" variant="outline" onClick={() => void signIn()}>
            Open the browser again
          </Button>
        ) : (
          <GoogleButton type="button" logo={googleLogo} onClick={() => void signIn()} />
        )}
      </div>
    </div>
  );
}

function SongHeader({ cover, title, children }: { cover: string; title: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-4">
      <img src={cover} alt="" className="size-24 shrink-0 rounded-lg object-cover" />
      <div className="min-w-0 break-words">
        <DialogTitle>{title}</DialogTitle>
        {children}
      </div>
    </div>
  );
}

export function PublishProgress({
  title,
  cover,
  progress,
  onCancel,
}: {
  title: string;
  cover: string;
  progress: ExportProgress | null;
  /** Undefined once it can't be stopped. */
  onCancel: (() => void) | undefined;
}) {
  const share = shareDone(progress);
  const step = share === null ? "Uploading…" : "Mixing your song…";
  return (
    <div className="flex flex-col gap-4 p-5">
      <SongHeader cover={cover} title={`Publishing ${title}`}>
        <DialogDescription aria-live="polite">{step}</DialogDescription>
      </SongHeader>
      <Progress aria-label={step} value={share === null ? null : share * 100}>
        <ProgressTrack className="h-1 overflow-hidden rounded-full bg-foreground/15">
          <ProgressIndicator className="h-full rounded-full bg-primary data-indeterminate:animate-pulse" />
        </ProgressTrack>
      </Progress>
      {onCancel ? (
        <Button type="button" variant="ghost" size="sm" className="self-end" onClick={onCancel}>
          Cancel
        </Button>
      ) : (
        <DialogClose variant="ghost" size="sm" className="self-end">
          Hide
        </DialogClose>
      )}
    </div>
  );
}

const COPIED_MS = 2000;

export function PublishDone({
  song,
  onPublishAgain,
}: {
  song: PublishedSong;
  /** Undefined right after publishing, when the song can't have changed. */
  onPublishAgain: (() => void) | undefined;
}) {
  const { url, title, isListed, cover, note } = song;
  const [isCopied, setIsCopied] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (!isCopied) return;
    const timer = setTimeout(() => setIsCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [isCopied]);

  const attempt = async (action: Promise<void>, failed: string) => {
    setProblem(null);
    try {
      await action;
      return true;
    } catch {
      setProblem(failed);
      return false;
    }
  };
  const copy = async () =>
    setIsCopied(await attempt(navigator.clipboard.writeText(url), "Couldn’t copy the link. Select it and copy it yourself."));
  const open = (place: SongPlace) =>
    void attempt(window.composer.songs.open({ url, title, place }), "Couldn’t open your browser. Copy the link instead.");

  return (
    <div className="flex flex-col gap-4 p-5">
      <SongHeader cover={cover} title={`${title} is live`}>
        <DialogDescription>
          {isListed ? "Anyone can play it, and it’s on your page." : "Only people with the link can find it."}
        </DialogDescription>
      </SongHeader>
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
      <div className="flex gap-2">
        <Input
          readOnly
          aria-label="Link to the song"
          className="flex-1"
          value={url.replace(/^https:\/\//, "")}
          onFocus={(event) => event.target.select()}
        />
        <Button type="button" className="w-24" onClick={() => void copy()}>
          <span aria-live="polite">{isCopied ? "Copied" : "Copy link"}</span>
        </Button>
      </div>
      {problem && (
        <p role="alert" className="text-xs text-danger">
          {problem}
        </p>
      )}
      <div className="flex items-center gap-2">
        <Button type="button" variant="secondary" size="sm" onClick={() => open("page")}>
          Open its page
        </Button>
        <Button type="button" variant="secondary" size="sm" onClick={() => open("x")}>
          Post on X
        </Button>
        <DialogClose variant="ghost" size="sm" className="ml-auto">
          Done
        </DialogClose>
      </div>
      {onPublishAgain && (
        <p className="border-t border-border pt-4 text-xs text-muted-foreground">
          Changed the song since?{" "}
          <Button type="button" variant="link" size="chip" className="-mx-2 inline" onClick={onPublishAgain}>
            <span className="underline underline-offset-4">Publish it again</span>
          </Button>{" "}
          as a new page.
        </p>
      )}
    </div>
  );
}
