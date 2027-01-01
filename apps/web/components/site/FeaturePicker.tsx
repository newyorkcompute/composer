"use client";

import { useState, type ReactNode } from "react";
import {
  Accordion,
  AccordionHeader,
  AccordionItem,
  AccordionPanel,
  AccordionTrigger,
} from "@composer/ui/components/accordion";
import { CopyButton } from "@/components/CopyButton";

interface Feature {
  title: string;
  text: string;
  /** Something to ask Composer for, to copy. */
  request: string;
  picture: ReactNode;
}

/** What Composer does, as a list. The picture beside it shows the one that is open. */
export function FeaturePicker({ features }: { features: [Feature, ...Feature[]] }) {
  const [picked, setPicked] = useState<string>();
  const open = picked ?? features[0].title;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-center gap-x-12 gap-y-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <Accordion
        collapsible={false}
        value={[open]}
        onValueChange={([title]) => title && setPicked(title)}
        // The tallest text is three lines and a request, so that the page below stays where it is.
        className="flex min-h-125 flex-col max-lg:order-last sm:min-h-120"
      >
        {features.map(({ title, text, request }, index) => (
          <AccordionItem key={title} value={title}>
            <AccordionHeader>
              <AccordionTrigger className="group -ms-2 flex min-h-11 items-center gap-3 ps-2 text-lg leading-6">
                <span
                  aria-hidden
                  className="size-1.5 shrink-0 rounded-full bg-border group-data-open:bg-(--track-0)"
                />
                {title}
              </AccordionTrigger>
            </AccordionHeader>
            <AccordionPanel className="ps-4.5 pt-1 pb-4 text-[0.9375rem] leading-6 text-pretty">
              {text}
              <div className="mt-3 flex items-center gap-2 rounded-2xl bg-secondary py-1 ps-4 pe-1 text-foreground">
                <p id={`request-${index}`} className="min-w-0 flex-1 py-1.5 leading-5.5 text-balance">
                  {request}
                </p>
                <CopyButton
                  variant="ghost"
                  label="Copy"
                  aria-describedby={`request-${index}`}
                  text={() => request}
                />
              </div>
            </AccordionPanel>
          </AccordionItem>
        ))}
      </Accordion>
      <div className="feature-pictures">
        {/* Hidden and not left out, so that they are loaded before someone picks them. */}
        {features.map(({ title, picture }) => (
          <div key={title} className={title === open ? "panel-picture" : "panel-picture invisible"}>
            {picture}
          </div>
        ))}
      </div>
    </div>
  );
}
