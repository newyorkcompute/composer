"use client";

import { X } from "lucide-react";

import type { ChatPicture } from "@composer/assistant/chat-pictures";
import { Button } from "@composer/ui/components/button";

/** The pictures of a message that was sent. */
export function SentPictures({ pictures }: { pictures: readonly ChatPicture[] }) {
  if (pictures.length === 0) return null;
  return (
    <div data-slot="message-pictures" className="flex max-w-[80%] flex-wrap justify-end gap-2">
      {pictures.map(({ url }, index) => (
        <img
          key={url}
          src={url}
          alt={`Attachment ${index + 1}`}
          className="max-h-48 max-w-full rounded-lg border object-contain"
        />
      ))}
    </div>
  );
}

/** The pictures that go with the message in the box. */
export function DraftPictureList({
  pictures,
  onRemove,
}: {
  pictures: readonly ChatPicture[];
  onRemove: (picture: ChatPicture) => void;
}) {
  if (pictures.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-2 px-2.5 pt-2.5" aria-label="Pictures to send">
      {pictures.map((picture, index) => (
        <li key={picture.url} className="relative">
          <img
            src={picture.url}
            alt={`Attachment ${index + 1}`}
            className="size-14 rounded-md border object-cover"
          />
          <Button
            type="button"
            variant="secondary"
            size="icon-xs"
            className="absolute -top-1.5 -right-1.5 size-5"
            aria-label={`Remove picture ${index + 1}`}
            onClick={() => onRemove(picture)}
          >
            <X />
          </Button>
        </li>
      ))}
    </ul>
  );
}
