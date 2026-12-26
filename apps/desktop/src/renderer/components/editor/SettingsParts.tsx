"use client";

import type { ReactNode } from "react";
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "@ui-sdk/react/collapsible";
import { ChevronRight } from "lucide-react";

import { Badge } from "@composer/ui/components/badge";

/** A box around settings that belong together. */
export function SettingsGroup({ children }: { children: ReactNode }) {
  return (
    <div className="divide-y divide-border rounded-lg border border-border bg-well">
      {children}
    </div>
  );
}

export function SettingsError({ children }: { children: ReactNode }) {
  return (
    <p className="mt-3 text-xs text-danger" role="alert">
      {children}
    </p>
  );
}

interface SettingsItemProps {
  /** Of the title, for the controls it names. */
  titleId: string;
  title: string;
  description: ReactNode;
}

/** One setting: what it does on the left and its control on the right. */
export function SettingsRow({
  titleId,
  title,
  description,
  control,
  children,
}: SettingsItemProps & {
  control?: ReactNode;
  /** Goes below, at full width. */
  children?: ReactNode;
}) {
  return (
    <section className="p-4" aria-labelledby={titleId}>
      <div className="flex items-center justify-between gap-6">
        <div className="min-w-0">
          <h3 id={titleId} className="text-sm font-medium">
            {title}
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {description}
          </p>
        </div>
        {control && <div className="flex shrink-0 items-center gap-2">{control}</div>}
      </div>
      {children}
    </section>
  );
}

/** A setting that opens to show its form. */
export function SettingsDisclosure({
  titleId,
  title,
  description,
  status,
  isActive,
  children,
}: SettingsItemProps & {
  status: string;
  isActive: boolean;
  children: ReactNode;
}) {
  return (
    <Collapsible render={<section aria-labelledby={titleId} />}>
      <div className="group/disclosure relative flex items-center gap-3 p-4">
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-medium">
            <CollapsibleTrigger
              id={titleId}
              className="rounded-sm outline-none after:absolute after:inset-0 focus-visible:after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring/50"
            >
              {title}
            </CollapsibleTrigger>
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {description}
          </p>
        </div>
        <Badge variant={isActive ? "secondary" : "outline"}>{status}</Badge>
        <ChevronRight
          size={16}
          aria-hidden
          className="shrink-0 text-muted-foreground transition-transform duration-150 ease-(--ease-out) group-hover/disclosure:text-foreground group-has-aria-expanded/disclosure:rotate-90 motion-reduce:transition-none"
        />
      </div>
      {/* Stays mounted, so closing it doesn't lose a key that is typed but not saved. */}
      <CollapsiblePanel keepMounted className="px-4 pb-4">
        {children}
      </CollapsiblePanel>
    </Collapsible>
  );
}
