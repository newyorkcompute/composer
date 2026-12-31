import { Button } from "@composer/ui/components/button";

/** Says that the model doesn't get the messages that came with the song, until the user says so. */
export function ChatOutsideNote({ isShown, onTrust }: { isShown: boolean; onTrust: () => void }) {
  if (!isShown) return null;
  return (
    <div className="flex items-center gap-2 border-t border-border px-4 py-2 text-xs text-muted-foreground">
      <span className="min-w-0 flex-1 text-pretty">
        Earlier messages came with the song, so the assistant doesn’t read them.
      </span>
      <Button type="button" variant="outline" size="xs" onClick={onTrust}>
        Let It Read Them
      </Button>
    </div>
  );
}
