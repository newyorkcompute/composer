import Link from "next/link";
import { Avatar } from "@composer/ui/components/avatar";
import { Button } from "@composer/ui/components/button";
import { Skeleton } from "@composer/ui/components/skeleton";

import { allowComment, removeComment } from "@/app/(site)/songs/[id]/actions";
import { ActionButton } from "@/components/ActionButton";
import { signInPath } from "@/lib/next-path";
import type { SongComment } from "@/lib/songs/comments";
import type { Song } from "@/lib/songs/songs";

import { CommentForm } from "./CommentForm";
import { CommentTime } from "./CommentTime";
import { ProfileLink } from "./links";
import { ReportSong } from "./ReportDialog";

export function Comments({
  song,
  comments,
  viewer: viewerOrLoading,
}: {
  song: Song;
  comments: SongComment[];
  /** Null when nobody is signed in. */
  viewer: { id: string; hasProfile: boolean } | null | "loading";
}) {
  const isLoading = viewerOrLoading === "loading";
  const viewer = isLoading ? null : viewerOrLoading;
  return (
    <section aria-labelledby="comments-title" className="flex flex-col gap-5">
      <h2 id="comments-title" className="text-xl font-medium">
        Comments
      </h2>
      {isLoading ? (
        <Skeleton className="h-11 w-44 rounded-full pointer-fine:h-9" />
      ) : viewer ? (
        <CommentForm songId={song.id} needsName={!viewer.hasProfile} />
      ) : (
        <Button
          variant="outline"
          size="xl"
          className="self-start"
          render={<Link href={signInPath(`/songs/${song.id}`)} />}
        >
          Sign in to comment
        </Button>
      )}
      {comments.length === 0 ? (
        <p className="text-muted-foreground">No comments yet.</p>
      ) : (
        <ul className="flex flex-col gap-5">
          {comments.map((comment) => (
            <CommentItem key={comment.id} song={song} comment={comment} viewerId={viewer?.id} />
          ))}
        </ul>
      )}
    </section>
  );
}

function CommentItem({ song, comment, viewerId }: { song: Song; comment: SongComment; viewerId?: string }) {
  const { id, author, authorId, seconds, text, isWaiting } = comment;
  const isOwner = viewerId === song.account_id;
  const isMine = viewerId === authorId;
  return (
    <li className="flex gap-3">
      <Avatar name={author.name} picture={author.picture} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-1">
          {/* There can be many, and few people open them, so only the page's shapes load ahead. */}
          <ProfileLink handle={author.handle} prefetch="auto" className="py-1 font-medium underline-offset-4 hover:underline">
            {author.name}
          </ProfileLink>
          <CommentTime seconds={seconds} />
        </div>
        <p className="text-pretty wrap-break-word">{text}</p>
        {isWaiting && (
          <p className="mt-1 text-sm text-muted-foreground">
            {isOwner ? "Only you and its writer see this. It may be spam." : "Waiting for the artist to approve it."}
          </p>
        )}
        <div className="-ms-2.5 mt-1 flex flex-wrap gap-1">
          {isOwner && isWaiting && (
            <ActionButton variant="quiet" size="sm" action={allowComment.bind(null, song.id, id)}>
              Post it
            </ActionButton>
          )}
          {(isOwner || isMine) && (
            <ActionButton variant="danger-quiet" size="sm" action={removeComment.bind(null, song.id, id)}>
              Delete
            </ActionButton>
          )}
          {!isMine && !isWaiting && <ReportSong songId={song.id} commentId={id} />}
        </div>
      </div>
    </li>
  );
}
