"use client";

import { useActionState, useId } from "react";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@composer/ui/components/dialog";
import { Button } from "@composer/ui/components/button";
import { Field, FieldLabel } from "@composer/ui/components/field";
import { Textarea } from "@composer/ui/components/textarea";

import { report } from "@/app/(site)/songs/[id]/actions";
import { FormButton, Problem, TextField } from "@/components/form-controls";
import { REPORT_REASONS } from "@/lib/songs/report-reasons";

import { submitTo } from "./submit-form";

/** For the song, or for one comment on it. */
export function ReportDialog({ songId, commentId }: { songId: string; commentId?: string }) {
  const what = commentId ? "comment" : "song";
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="quiet" size={commentId ? "sm" : "xl"} />}>
        {commentId ? "Report" : "Report this song"}
      </DialogTrigger>
      <DialogBackdrop />
      <DialogContent className="w-[min(30rem,calc(100vw-2rem))] p-5 sm:p-6">
        <DialogTitle size="lg">Report this {what}</DialogTitle>
        <DialogDescription size="lg">You don’t need an account. We read every report.</DialogDescription>
        <ReportForm songId={songId} commentId={commentId} />
      </DialogContent>
    </Dialog>
  );
}

function ReportForm({ songId, commentId }: { songId: string; commentId?: string }) {
  const [state, action, isPending] = useActionState(report.bind(null, songId), { status: "idle" });
  const problemId = useId();

  if (state.status === "sent") {
    return (
      <div className="mt-5 flex flex-col items-start gap-5">
        <p role="status">Thanks. We’ll look at it.</p>
        <DialogClose variant="outline" size="xl">
          Close
        </DialogClose>
      </div>
    );
  }
  return (
    <form onSubmit={submitTo(action)} className="mt-5 flex flex-col gap-5">
      {commentId && <input type="hidden" name="comment" value={commentId} />}
      <fieldset className="flex flex-col">
        <legend className="mb-1 font-medium">What’s wrong?</legend>
        {Object.entries(REPORT_REASONS).map(([reason, label]) => (
          <label key={reason} className="flex min-h-11 items-center gap-3 pointer-fine:min-h-9">
            {/* eslint-disable-next-line no-restricted-syntax -- a plain list of choices in a form */}
            <input type="radio" name="reason" value={reason} required className="size-4 shrink-0 accent-primary" />
            {label}
          </label>
        ))}
      </fieldset>
      <Field>
        <FieldLabel className="text-base">Details, if they help</FieldLabel>
        <Textarea name="details" maxLength={2000} className="min-h-20 text-base md:text-base" />
      </Field>
      <TextField label="Your email, if you’d like an answer" name="email" type="email" autoComplete="email" />
      <Problem id={problemId}>{state.status === "error" ? state.message : undefined}</Problem>
      <div className="flex justify-end gap-2">
        <DialogClose variant="ghost" size="xl">
          Cancel
        </DialogClose>
        <FormButton primary disabled={isPending} focusableWhenDisabled>
          {isPending ? "Sending…" : "Send report"}
        </FormButton>
      </div>
    </form>
  );
}
