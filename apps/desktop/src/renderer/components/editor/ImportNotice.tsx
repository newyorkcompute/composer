import { CircleAlert, Info, LoaderCircle, X } from "lucide-react";
import { Button } from "@composer/ui/components/button";
import { SPLICE_PLANS_PAGE } from "@composer/desktop/shared/splice";
import type { ImportNoticeState } from "@/hooks/useEditorFileImport";

const ICONS = {
  progress: { Icon: LoaderCircle, className: "shrink-0 animate-spin" },
  info: { Icon: Info, className: "shrink-0" },
  error: { Icon: CircleAlert, className: "shrink-0 text-destructive" },
};

/** Import progress and results worth reading, over the bottom of the arrangement. */
export function ImportNotice({
  notice,
  onDismiss,
}: {
  notice: ImportNoticeState | null;
  onDismiss: () => void;
}) {
  if (!notice) return null;
  const { Icon, className } = ICONS[notice.kind];
  return (
    <div className="editor-import-notice" role={notice.kind === "error" ? "alert" : "status"}>
      <Icon size={16} className={className} aria-hidden />
      <span>{notice.message}</span>
      {notice.kind !== "progress" && notice.offersSplicePlans && (
        <Button
          type="button"
          variant="outline"
          size="xs"
          className="shrink-0"
          onClick={() => void window.composer.splice.openPage(SPLICE_PLANS_PAGE)}
        >
          See plans
        </Button>
      )}
      {notice.kind !== "progress" && (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="shrink-0"
          aria-label={notice.kind === "error" ? "Dismiss import error" : "Dismiss import note"}
          onClick={onDismiss}
        >
          <X size={14} aria-hidden />
        </Button>
      )}
    </div>
  );
}
