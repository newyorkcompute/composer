"use client";

import * as React from "react";
import {
  Accordion,
  AccordionHeader,
  AccordionItem,
  AccordionPanel as UiAccordionPanel,
  AccordionTrigger as UiAccordionTrigger,
} from "@ui-sdk/react/accordion";

import { mergePartClassName } from "@composer/ui/lib/utils";

function AccordionTrigger({ className, ...props }: React.ComponentProps<typeof UiAccordionTrigger>) {
  return (
    <UiAccordionTrigger
      className={mergePartClassName(
        "w-full rounded-lg text-left font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 data-open:text-foreground",
        className,
      )}
      {...props}
    />
  );
}

/** Opens and closes at once, so that what is under it doesn't slide away from the pointer. */
function AccordionPanel({ className, ...props }: React.ComponentProps<typeof UiAccordionPanel>) {
  return (
    <UiAccordionPanel className={mergePartClassName("text-muted-foreground", className)} {...props} />
  );
}

export { Accordion, AccordionHeader, AccordionItem, AccordionPanel, AccordionTrigger };
