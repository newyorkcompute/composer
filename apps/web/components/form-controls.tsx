import { Button } from "@composer/ui/components/button";
import { Field, FieldLabel, FieldProblem } from "@composer/ui/components/field";
import { Input } from "@composer/ui/components/input";
import { cn } from "@composer/ui/lib/utils";
import Link, { type LinkProps } from "next/link";
import type { ComponentProps, ReactNode } from "react";

/** Sends the form it is in, unless its type is "button". */
export function FormButton({
  primary = false,
  className,
  ...props
}: Omit<ComponentProps<typeof Button>, "variant" | "size"> & { primary?: boolean }) {
  return (
    <Button
      type="submit"
      size="xl"
      variant={primary ? "default" : "outline"}
      // Long labels wrap on a small phone.
      className={cn("h-auto min-h-11 py-1.5 whitespace-normal pointer-fine:h-auto pointer-fine:min-h-9", className)}
      {...props}
    />
  );
}

export function PrimaryLink<Path extends string>(props: LinkProps<Path>) {
  return <Button size="xl" render={<Link {...props} />} />;
}

export function TextField({
  label,
  problem,
  ...props
}: Omit<ComponentProps<typeof Input>, "size"> & { label: string; problem?: string }) {
  return (
    <Field invalid={problem !== undefined}>
      <FieldLabel className="text-base">{label}</FieldLabel>
      <Input size="xl" {...props} />
      <FieldProblem className="text-sm">{problem}</FieldProblem>
    </Field>
  );
}

export function Problem({ id, children }: { id: string; children?: ReactNode }) {
  return children ? (
    <p id={id} role="alert" className="text-sm text-danger">
      {children}
    </p>
  ) : null;
}
