import Link, { type LinkProps } from "next/link";
import type { ComponentProps, ReactNode } from "react";

const BUTTON =
  "inline-flex min-h-12 cursor-pointer items-center justify-center rounded-lg border px-5 font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-default disabled:opacity-60";

/** Big enough for a thumb, unlike the desktop app's buttons. */
const buttonLook = (primary = false) =>
  `${BUTTON} ${
    primary
      ? "border-transparent bg-primary text-primary-foreground hover:opacity-90"
      : "border-border text-foreground hover:bg-accent"
  }`;

export function Button({
  primary = false,
  className = "",
  ...props
}: ComponentProps<"button"> & { primary?: boolean }) {
  return <button type="submit" className={`${buttonLook(primary)} ${className}`} {...props} />;
}

export function PrimaryLink<Path extends string>(props: LinkProps<Path>) {
  return <Link className={buttonLook(true)} {...props} />;
}

export function TextField({
  label,
  problem,
  id,
  ...props
}: ComponentProps<"input"> & { label: string; id: string; problem?: string }) {
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="font-medium">
        {label}
      </label>
      <input
        id={id}
        aria-invalid={problem ? true : undefined}
        aria-describedby={problem ? `${id}-problem` : undefined}
        className="min-h-12 rounded-lg border border-border bg-card px-4 text-base outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
        {...props}
      />
      <Problem id={`${id}-problem`}>{problem}</Problem>
    </div>
  );
}

export function Problem({ id, children }: { id: string; children?: ReactNode }) {
  return children ? (
    <p id={id} role="alert" className="text-sm text-destructive">
      {children}
    </p>
  ) : null;
}
