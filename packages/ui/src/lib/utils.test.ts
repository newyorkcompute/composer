import { expect, it } from "vitest";

import { cn } from "@composer/ui/lib/utils";

it("keeps the caption size next to a text color", () => {
  expect(cn("text-caption text-muted-foreground")).toBe("text-caption text-muted-foreground");
  expect(cn("text-xs", "text-caption")).toBe("text-caption");
});
