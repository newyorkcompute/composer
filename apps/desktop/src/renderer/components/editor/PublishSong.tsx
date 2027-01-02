"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { SONG_TEXT_LIMITS } from "@composer/cloud/songs-contract";
import type { Project } from "@composer/song";
import { Button } from "@composer/ui/components/button";
import { Dialog, DialogBackdrop, DialogContent } from "@composer/ui/components/dialog";
import { ToolbarButton } from "@ui-sdk/react/toolbar";
import { getCredits, refreshCredits, subscribeCredits } from "@/hooks/credits";
import { useComposerSignIn } from "@/hooks/useComposerSignIn";
import type { Notice } from "@/hooks/useNoticeToast";
import type { ExportProgress, PublishDetails, PublishResult } from "@/hooks/useProjectExport";
import { lyricsIn, musicCompaniesIn } from "@/lib/audio/song-details";
import { coverSource, PublishSongForm, useOwnCover, type PublishDraft } from "./PublishSongForm";
import { PublishDone, PublishNotYet, PublishProgress, PublishSignIn, type PublishedSong } from "./PublishSongSteps";

/** `live` is right after publishing, and `back` is later, when the song may have changed since. */
type Step = "form" | "publishing" | "live" | "back";

interface PublishSongProps {
  project: Project;
  /** While something else is being exported or recorded. */
  disabled: boolean;
  progress: ExportProgress | null;
  /** Undefined while nothing can be stopped. */
  onCancel: (() => void) | undefined;
  onPublish: (details: PublishDetails) => Promise<PublishResult>;
  /** Says how it went when nobody has the window open. */
  onNotice: (notice: Notice) => void;
}

/**
 * The button in the top bar and its window, from signing in to the song's link.
 * Keeps what was typed while the window is closed. Give it a new `key` for another song.
 */
export function PublishSong({ project, disabled, progress, onCancel, onPublish, onNotice }: PublishSongProps) {
  const account = useComposerSignIn();
  const credits = useSyncExternalStore(subscribeCredits, getCredits);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState<Partial<PublishDraft>>({});
  const { step, setStep, problem, published, publish } = usePublishing({ isSeen: open, onPublish, onNotice });

  const contentRef = useRef<HTMLDivElement>(null);
  const isSignedIn = Boolean(account.status?.email);
  useEffect(() => {
    // The button that they pressed left with its step, and Escape only works with the focus inside.
    if (open && !contentRef.current?.contains(document.activeElement)) contentRef.current?.focus();
  }, [open, step, isSignedIn]);

  const change = (part: Partial<PublishDraft>) => setTyped((current) => ({ ...current, ...part }));
  const ownCover = useOwnCover((coverPicture) => change({ coverPicture, usesOwnCover: true }));

  // Our server lets only some people publish on a site that isn't open to everyone.
  const isRefused = credits != null && credits.credits !== null && !credits.songs;
  if (!account.status?.isAvailable || isRefused) return null;

  const profileName = credits?.profileName;
  const draft = draftOf(project, account.status.name, typed, profileName);
  const show = () => {
    if (published && step !== "publishing") setStep("back");
    // Their first song made their page, or they changed their name there.
    refreshCredits();
    setOpen(true);
  };

  const obstacle = obstacleIn(project);
  let content;
  if (step === "publishing") {
    content = <PublishProgress title={draft.title} cover={coverSource(draft)} progress={progress} onCancel={onCancel} />;
  } else if (published && step !== "form") {
    content = <PublishDone song={published} onPublishAgain={step === "back" ? () => setStep("form") : undefined} />;
  } else if (obstacle) {
    content = <PublishNotYet {...obstacle} />;
  } else if (!isSignedIn) {
    content = <PublishSignIn {...account} />;
  } else {
    content = (
      <PublishSongForm
        draft={draft}
        hasProfile={Boolean(profileName)}
        ownCover={ownCover}
        problem={problem}
        onChange={change}
        onPublish={(details) => {
          ownCover.reset();
          void publish(details, coverSource(draft));
        }}
      />
    );
  }

  return (
    <>
      <ToolbarButton
        disabled={disabled && step !== "publishing"}
        render={<Button type="button" variant="secondary" size="sm" className="ml-1" aria-haspopup="dialog" onClick={show} />}
      >
        {published ? "Published" : "Publish"}
      </ToolbarButton>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogBackdrop />
        <DialogContent
          ref={contentRef}
          // Only the form starts in a field. Elsewhere the first control is one to leave with, or the link.
          initialFocus={step === "form" && isSignedIn ? "auto" : "content"}
          className="w-[min(30rem,calc(100vw-2rem))] scroll-pb-24"
        >
          {content}
        </DialogContent>
      </Dialog>
    </>
  );
}

/** What the form says now. The song page shows the name on their profile, whatever we send. */
function draftOf(
  project: Project,
  accountName: string | undefined,
  typed: Partial<PublishDraft>,
  profileName: string | undefined,
): PublishDraft {
  const draft = { ...firstDraft(project, accountName), ...typed };
  return profileName ? { ...draft, artistName: profileName } : draft;
}

/** What the song and the account already say. */
function firstDraft(project: Project, accountName = ""): PublishDraft {
  return {
    artistName: accountName.slice(0, SONG_TEXT_LIMITS.artistName),
    title: project.name.slice(0, SONG_TEXT_LIMITS.title),
    genre: "",
    description: "",
    lyrics: lyricsIn(project).slice(0, SONG_TEXT_LIMITS.lyrics),
    cover: "long-way-home",
    usesOwnCover: false,
    isListed: true,
  };
}

/** Publishes, and tells how it went in the window or, once that is closed, in a notice. */
function usePublishing({
  isSeen,
  onPublish,
  onNotice,
}: { isSeen: boolean } & Pick<PublishSongProps, "onPublish" | "onNotice">) {
  const [step, setStep] = useState<Step>("form");
  const [problem, setProblem] = useState<string | null>(null);
  const [published, setPublished] = useState<PublishedSong | null>(null);

  // Publishing goes on after this is gone, such as when they open another song.
  const seen = useRef(false);
  useEffect(() => {
    seen.current = isSeen;
    return () => {
      seen.current = false;
    };
  }, [isSeen]);

  const publish = async (details: PublishDetails, cover: string) => {
    setProblem(null);
    setStep("publishing");
    const result = await onPublish(details);
    if ("problem" in result) {
      setStep("form");
      setProblem(result.problem);
      if (result.problem && !seen.current) onNotice({ kind: "error", message: result.problem });
      return;
    }
    const { url, note } = result;
    const { title, isListed } = details;
    setPublished({ url, note, title, isListed, cover });
    setStep("live");
    if (seen.current) return;
    onNotice({
      kind: "success",
      message: note ? `Song published. ${note}` : "Song published.",
      action: { label: "Copy link", onAction: () => void navigator.clipboard.writeText(url) },
    });
  };

  return { step, setStep, problem, published, publish };
}

/** Why the song can't go online as it is, or null. */
function obstacleIn(project: Project): { title: string; reason: string } | null {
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
