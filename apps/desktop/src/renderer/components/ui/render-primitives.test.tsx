// @vitest-environment jsdom
import "../../../test/setup-react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Attachment, AttachmentTrigger } from "./attachment";
import { Bubble, BubbleContent } from "./bubble";
import { Marker } from "./marker";

describe("UI SDK render prop composition wrappers", () => {
  it("composes AttachmentTrigger, BubbleContent, and Marker via render prop", () => {
    render(
      <div>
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
