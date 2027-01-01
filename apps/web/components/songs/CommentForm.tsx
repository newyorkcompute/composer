"use client";

import { useActionState, useEffect, useId, useRef } from "react";
import { Input } from "@composer/ui/components/input";

import { writeComment } from "@/app/(site)/songs/[id]/actions";
import { FormButton, Problem, TextField } from "@/components/form-controls";

import { songTime } from "./song-time";
import { useSongPlayback } from "./SongPlayback";

export function CommentForm({ songId, needsName }: { songId: string; /** They have no profile yet. */ needsName: boolean }) {
  const { second } = useSongPlayback();
  const [state, action, isPending] = useActionState(writeComment.bind(null, songId), { status: "idle" });
  const problemId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const label = `Comment at ${songTime(second)}`;
  const problem = state.status === "error" ? state : undefined;

  useEffect(() => {
    if (state.status === "error") inputRef.current?.focus();
  }, [state]);

  return (
    <form action={action} className="flex flex-col gap-3">
      {needsName && (
        <TextField label="Your name, as others will see it" name="name" autoComplete="name" maxLength={60} required />
      )}
      <div className="flex gap-2">
        <input type="hidden" name="seconds" value={second} />
        <Input
          ref={inputRef}
          name="text"
          size="xl"
          maxLength={500}
          required
          autoComplete="off"
          aria-label={label}
          placeholder={label}
          aria-invalid={problem !== undefined}
          aria-describedby={problem && problemId}
          // The form clears itself after each try. Put back what they typed.
          key={problem?.text}
          defaultValue={problem?.text}
          className="min-w-0 flex-1"
        />
        <FormButton disabled={isPending} focusableWhenDisabled>
          {isPending ? "Posting…" : "Post"}
        </FormButton>
      </div>
      <Problem id={problemId}>{problem?.message}</Problem>
      {state.status === "waiting" && (
        // The list says the same beside the comment.
        <p role="status" className="sr-only">
          Your comment is waiting for the artist to approve it.
        </p>
      )}
    </form>
  );
}
