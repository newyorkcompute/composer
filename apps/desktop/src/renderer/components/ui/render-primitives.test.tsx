// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Attachment, AttachmentTrigger } from "./attachment";
import { Badge } from "./badge";
import { Bubble, BubbleContent } from "./bubble";
import { Button } from "./button";
import { Marker } from "./marker";

describe("UI SDK render prop composition wrappers", () => {
  it("composes Button with render prop and enforces focusableWhenDisabled", async () => {
    const user = userEvent.setup();
    const onDisabledClick = vi.fn();

    render(
      <div>
        <Button render={<a href="#export" />} variant="outline">
          Export link
        </Button>
        <Button disabled focusableWhenDisabled onClick={onDisabledClick}>
          Blocked action
        </Button>
      </div>,
    );

    const link = screen.getByRole("link", { name: "Export link" });
    expect(link).toHaveAttribute("data-slot", "button");
    expect(link).toHaveAttribute("data-variant", "outline");
    expect(link).toHaveAttribute("href", "#export");

    const blocked = screen.getByRole("button", { name: "Blocked action" });
    expect(blocked).toHaveAttribute("aria-disabled", "true");
    expect(blocked).toHaveAttribute("data-disabled", "");
    await user.click(blocked);
    expect(onDisabledClick).not.toHaveBeenCalled();
  });

  it("composes Badge, AttachmentTrigger, BubbleContent, and Marker via render prop", () => {
    render(
      <div>
        <Badge render={<a href="#tag" />} variant="secondary">
          MIDI
        </Badge>
        <Attachment>
          <AttachmentTrigger
            render={<a href="#clip" />}
            aria-label="Open attachment"
          />
        </Attachment>
        <Bubble>
          <BubbleContent render={<button type="button" />}>
            Editable bubble
          </BubbleContent>
        </Bubble>
        <Marker render={<a href="#section" />} variant="border">
          Chorus
        </Marker>
      </div>,
    );

    const badgeLink = screen.getByRole("link", { name: "MIDI" });
    expect(badgeLink).toHaveAttribute("data-slot", "badge");
    expect(badgeLink).toHaveAttribute("data-variant", "secondary");

    const attachmentLink = screen.getByRole("link", {
      name: "Open attachment",
    });
    expect(attachmentLink).toHaveAttribute("data-slot", "attachment-trigger");
    expect(attachmentLink).not.toHaveAttribute("type");

    const bubbleButton = screen.getByRole("button", {
      name: "Editable bubble",
    });
    expect(bubbleButton).toHaveAttribute("data-slot", "bubble-content");

    const markerLink = screen.getByRole("link", { name: "Chorus" });
    expect(markerLink).toHaveAttribute("data-slot", "marker");
    expect(markerLink).toHaveAttribute("data-variant", "border");
  });
});
