import { CircleAlert, LoaderCircle, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ImportNoticeState } from "@/hooks/useEditorFileImport";

/** Import progress and errors, over the bottom of the arrangement. */
export function ImportNotice({
  notice,
  onDismiss,
}: {
  notice: ImportNoticeState | null;
  onDismiss: () => void;
}) {
  if (!notice) return null;
  const isError = notice.kind === "error";
  return (
    <div className="editor-import-notice" role={isError ? "alert" : "status"}>
      {isError ? (
        <CircleAlert size={16} className="shrink-0 text-destructive" aria-hidden />
      ) : (
        <LoaderCircle size={16} className="shrink-0 animate-spin" aria-hidden />
      )}
      <span>{notice.message}</span>
      {isError && (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="shrink-0"
          aria-label="Dismiss import error"
          onClick={onDismiss}
        >
          <X size={14} aria-hidden />
        </Button>
      )}
    </div>
  );
}
