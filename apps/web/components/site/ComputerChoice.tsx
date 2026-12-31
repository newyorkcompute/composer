"use client";

import { useId, useState } from "react";
import { RadioChip, RadioChips } from "@composer/ui/components/radio-chips";
import { COMPUTERS, type Computer } from "@/lib/computers";

/** Goes in the form for updates, which sends the answer as `computer`. */
export function ComputerChoice() {
  // Kept here, because the form clears itself after each try.
  const [computer, setComputer] = useState<Computer | null>(null);
  const labelId = useId();
  return (
    <div className="mb-2 flex flex-col gap-2">
      <p id={labelId} className="text-sm font-medium">
        Your computer
      </p>
      <RadioChips
        aria-labelledby={labelId}
        name="computer"
        required
        value={computer}
        onValueChange={(next, { reason }) => {
          if (reason !== "reset") setComputer(next);
        }}
      >
        {COMPUTERS.map(({ id, name }) => (
          <RadioChip
            key={id}
            value={id}
            className="h-11 cursor-pointer rounded-full px-4 text-sm not-data-checked:text-foreground"
          >
            {name}
          </RadioChip>
        ))}
      </RadioChips>
    </div>
  );
}
