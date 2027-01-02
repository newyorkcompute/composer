import { PauseIcon, PlayIcon } from "lucide-react";
import { Button } from "@composer/ui/components/button";

export function RoundPlayButton({
  title,
  isPlaying,
  waits = false,
  onClick,
}: {
  title: string;
  isPlaying: boolean;
  waits?: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      size="icon"
      className="size-11 rounded-full [&_svg]:fill-current"
      aria-label={`${isPlaying ? "Pause" : "Play"} ${title}`}
      inert={waits}
      onClick={onClick}
    >
      {isPlaying ? <PauseIcon /> : <PlayIcon className="ms-0.5" />}
    </Button>
  );
}
