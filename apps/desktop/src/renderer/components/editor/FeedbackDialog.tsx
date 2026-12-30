"use client";

import { useId, useState, type FormEvent } from "react";
import { Button } from "@composer/ui/components/button";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@composer/ui/components/dialog";
import { Input } from "@composer/ui/components/input";
import { RadioChip, RadioChips } from "@composer/ui/components/radio-chips";
import { Textarea } from "@composer/ui/components/textarea";
import { toast } from "@composer/ui/components/toast";
import {
  FEEDBACK_MAX_LENGTH,
  FEEDBACK_TOPICS,
  feedbackEmailSchema,
  type FeedbackTopic,
} from "../../../shared/feedback";

type Draft = { id: string; topic: FeedbackTopic | null; message: string; email: string };
type Problem = { field: "message" | "email" | "sending"; text: string };

const emptyDraft = (): Draft => ({ id: crypto.randomUUID(), topic: null, message: "", email: "" });

/** Keeps what was typed while it is closed, until it was sent. */
export function FeedbackDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const formId = useId();
  const [draft, setDraft] = useState(emptyDraft);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [isSending, setIsSending] = useState(false);

  const change = (part: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...part }));
    setProblem(null);
  };

  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (isSending) return;
    const message = draft.message.trim();
    const email = draft.email.trim();
    if (!message) {
      setProblem({ field: "message", text: "Write your feedback first." });
      document.getElementById(`${formId}-message`)?.focus();
      return;
    }
    if (email && !feedbackEmailSchema.safeParse(email).success) {
      setProblem({ field: "email", text: "Enter an email address like name@example.com." });
      document.getElementById(`${formId}-email`)?.focus();
      return;
    }
    setProblem(null);
    setIsSending(true);
    try {
      await window.composer.feedback.send({
        id: draft.id,
        topic: draft.topic ?? undefined,
        message,
        email: email || undefined,
      });
      setDraft(emptyDraft());
      onOpenChange(false);
      toast.success("Thanks for your feedback");
    } catch (error) {
      console.error("Feedback was not sent:", error);
      setProblem({
        field: "sending",
        text: "Unable to send. Check your connection and try again.",
      });
    } finally {
      setIsSending(false);
    }
  };

  const problemWith = (field: Problem["field"]) =>
    problem?.field === field ? (
      <p id={`${formId}-${field}-problem`} role="alert" className="text-xs text-(--color-text-danger)">
        {problem.text}
      </p>
    ) : null;
  const describedBy = (field: Problem["field"]) =>
    problem?.field === field
      ? { "aria-invalid": true, "aria-describedby": `${formId}-${field}-problem` }
      : {};

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop />
      <DialogContent className="w-[min(26rem,calc(100vw-2rem))]">
        <form className="flex flex-col gap-4 p-5" onSubmit={(event) => void send(event)} noValidate>
          <div>
            <DialogTitle>Send feedback</DialogTitle>
            <DialogDescription>Tell us what’s broken or what you’d like to see.</DialogDescription>
          </div>
          <RadioChips
            aria-label="What is it about?"
            value={draft.topic}
            onValueChange={(topic) => change({ topic })}
            disabled={isSending}
          >
            {FEEDBACK_TOPICS.map((topic) => (
              <RadioChip key={topic} value={topic}>
                {topic}
              </RadioChip>
            ))}
          </RadioChips>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${formId}-message`} className="text-xs font-medium">
              Your feedback
            </label>
            <Textarea
              id={`${formId}-message`}
              className="max-h-60 min-h-28 resize-none"
              maxLength={FEEDBACK_MAX_LENGTH}
              required
              readOnly={isSending}
              value={draft.message}
              onChange={(event) => change({ message: event.target.value })}
              {...describedBy("message")}
            />
            {problemWith("message")}
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${formId}-email`} className="text-xs font-medium">
              Email <span className="font-normal text-muted-foreground">(optional, if you’d like a reply)</span>
            </label>
            <Input
              id={`${formId}-email`}
              type="email"
              autoComplete="email"
              readOnly={isSending}
              value={draft.email}
              onChange={(event) => change({ email: event.target.value })}
              {...describedBy("email")}
            />
            {problemWith("email")}
          </div>
          <p className="text-xs text-muted-foreground">
            This also sends your Composer and system version, but not your song or chat.
          </p>
          {problemWith("sending")}
          <div className="flex justify-end gap-2">
            <DialogClose variant="ghost" size="sm">
              Cancel
            </DialogClose>
            <Button type="submit" size="sm" disabled={isSending} focusableWhenDisabled>
              {isSending ? "Sending…" : "Send"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
