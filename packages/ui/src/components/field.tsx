"use client";

import * as React from "react";
import {
  Field as UiField,
  FieldDescription as UiFieldDescription,
  FieldError as UiFieldError,
  FieldLabel as UiFieldLabel,
} from "@ui-sdk/react/field";

import { mergePartClassName } from "@composer/ui/lib/utils";

/** A control with its label, hint and error, which it connects for screen readers. */
function Field({ className, ...props }: React.ComponentProps<typeof UiField>) {
  return <UiField className={mergePartClassName("flex flex-col gap-1.5", className)} {...props} />;
}

function FieldLabel({
  className,
  quiet = false,
  ...props
}: React.ComponentProps<typeof UiFieldLabel> & { quiet?: boolean }) {
  return (
    <UiFieldLabel
      className={mergePartClassName(
        quiet ? "text-xs text-muted-foreground" : "text-xs font-medium",
        className,
      )}
      {...props}
    />
  );
}

function FieldHint({ className, ...props }: React.ComponentProps<typeof UiFieldDescription>) {
  return (
    <UiFieldDescription
      className={mergePartClassName("text-caption text-muted-foreground", className)}
      {...props}
    />
  );
}

/** Shows its text while there is any. The field around it needs `invalid` too. */
function FieldProblem({
  className,
  children,
  ...props
}: Omit<React.ComponentProps<typeof UiFieldError>, "match">) {
  if (!children) return null;
  return (
    <UiFieldError role="alert" match className={mergePartClassName("text-xs text-danger", className)} {...props}>
      {children}
    </UiFieldError>
  );
}

export { Field, FieldHint, FieldLabel, FieldProblem };
