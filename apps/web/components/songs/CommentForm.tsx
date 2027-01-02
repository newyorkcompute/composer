"use client";

import { useActionState, useEffect, useId, useRef, useState } from "react";
import { Input } from "@composer/ui/components/input";

import { writeComment, type CommentState } from "@/app/(site)/songs/[id]/actions";
import { FormButton, Problem, TextField } from "@/components/form-controls";

import { songTime } from "./song-time";
import { useSongPlayback } from "./SongPlayback";
import { submitTo } from "./submit-form";

export function CommentForm({ songId, needsName }: { songId: string; /** They have no profile yet. */ needsName: boolean }) {
  const second = useSongPlayback().playback?.second ?? 0;
  const [text, setText] = useState("");
  const [state, action, isPending] = useActionState(
    async (previous: CommentState, form: FormData) => {
      const next = await writeComment(songId, previous, form);
      // They may have started on the next comment already.
      if (next.status !== "error") setText((current) => (current === form.get("text") ? "" : current));
      return next;
    },
    { status: "idle" },
  );
  const problemId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const label = `Comment at ${songTime(second)}`;
  const problem = state.status === "error" ? state : undefined;

  useEffect(() => {
    if (state.status === "error") inputRef.current?.focus();
  }, [state]);

  return (
    <form onSubmit={submitTo(action)} className="flex flex-col gap-3">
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
          value={text}
          onChange={(event) => setText(event.target.value)}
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
