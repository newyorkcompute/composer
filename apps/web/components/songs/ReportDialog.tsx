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

import { reportProfile } from "@/app/(site)/people/[handle]/actions";
import { report } from "@/app/(site)/songs/[id]/actions";
import { FormButton, Problem, TextField } from "@/components/form-controls";
import { PROFILE_REPORT_REASONS } from "@/lib/songs/profile-settings";
import type { ReportState } from "@/lib/songs/read-report";
import { REPORT_REASONS } from "@/lib/songs/report-reasons";

import { submitTo } from "./submit-form";

interface ReportWindow {
  /** "song", "comment" or "profile". */
  what: string;
  reasons: Record<string, string>;
  send: (state: ReportState, form: FormData) => Promise<ReportState>;
}

/** For the song, or for one comment on it. */
export function ReportSong({ songId, commentId }: { songId: string; commentId?: string }) {
  return (
    <ReportDialog
      what={commentId ? "comment" : "song"}
      reasons={REPORT_REASONS}
      send={(state, form) => {
        if (commentId) form.set("comment", commentId);
        return report(songId, state, form);
      }}
    />
  );
}

export function ReportProfile({ handle }: { handle: string }) {
  return <ReportDialog what="profile" reasons={PROFILE_REPORT_REASONS} send={reportProfile.bind(null, handle)} />;
}

function ReportDialog(props: ReportWindow) {
  const { what } = props;
  const isSmall = what === "comment";
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="quiet" size={isSmall ? "sm" : "xl"} />}>
        {isSmall ? "Report" : `Report this ${what}`}
      </DialogTrigger>
      <DialogBackdrop />
      <DialogContent className="w-[min(30rem,calc(100vw-2rem))] p-5 sm:p-6">
        <DialogTitle size="lg">Report this {what}</DialogTitle>
        <DialogDescription size="lg">You don’t need an account. We read every report.</DialogDescription>
        <ReportForm {...props} />
      </DialogContent>
    </Dialog>
  );
}

function ReportForm({ reasons, send }: ReportWindow) {
  const [state, action, isPending] = useActionState(send, { status: "idle" });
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
      <fieldset className="flex flex-col">
        <legend className="mb-1 font-medium">What’s wrong?</legend>
        {Object.entries(reasons).map(([reason, label]) => (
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
