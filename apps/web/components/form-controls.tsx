import { Button, buttonVariants } from "@composer/ui/components/button";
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
      className={cn("h-auto min-h-12 py-2 whitespace-normal", className)}
      {...props}
    />
  );
}

export function PrimaryLink<Path extends string>(props: LinkProps<Path>) {
  return <Link className={buttonVariants({ size: "xl" })} {...props} />;
}

export function TextField({
  label,
  problem,
  id,
  ...props
}: Omit<ComponentProps<typeof Input>, "size"> & { label: string; id: string; problem?: string }) {
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="font-medium">
        {label}
      </label>
      <Input
        id={id}
        size="xl"
        aria-invalid={problem ? true : undefined}
        aria-describedby={problem ? `${id}-problem` : undefined}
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
