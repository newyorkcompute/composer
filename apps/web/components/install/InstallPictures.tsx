import { MousePointer2Icon, MoveRightIcon, TriangleAlertIcon } from "lucide-react";
import type { ReactNode } from "react";
import composerIcon from "../../../desktop/assets/Composer.svg";

/*
 * Simple drawings of what macOS 15 and later show, for InstallDialog, whose steps say the same in
 * words. They are drawn here so that they stay sharp and follow the light or dark page.
 */

/** The window of the downloaded file. */
export function DragPicture() {
  return (
    <MacWindow title="Composer">
      <div className="grid flex-1 grid-cols-[1fr_auto_1fr] items-center px-3 pb-2">
        <FileIcon name="Composer">
          <AppIcon className="size-14" />
        </FileIcon>
        <MoveRightIcon className="mb-5 size-7" />
        <FileIcon name="Applications">
          <svg viewBox="0 0 56 56" className="size-14 fill-(--color-folder)">
            <path d="M4 14a5 5 0 0 1 5-5h11.5a5 5 0 0 1 3.6 1.5L27.5 14H47a5 5 0 0 1 5 5v2H4z" opacity="0.7" />
            <rect x="4" y="18" width="48" height="30" rx="5" />
          </svg>
        </FileIcon>
      </div>
    </MacWindow>
  );
}

/** The warning when Composer opens for the first time. */
export function BlockedPicture() {
  return (
    <MacPanel className="gap-2 p-3.5">
      <div className="relative w-fit">
        <TriangleAlertIcon className="size-9 fill-warning text-(--color-text-on-bright)" />
        <AppIcon className="absolute -right-1.5 -bottom-1 size-5" />
      </div>
      <p className="text-xs font-semibold">“Composer” Not Opened</p>
      <p className="text-[0.6875rem] leading-snug text-muted-foreground">
        Apple could not verify “Composer” is free of malware that may harm your Mac or compromise
        your privacy.
      </p>
      <div className="mt-auto grid grid-cols-2 gap-2">
        <MacButton>Move to Trash</MacButton>
        <MacButton isTarget>Done</MacButton>
      </div>
    </MacPanel>
  );
}

/** The part of System Settings that lets Composer through. */
export function OpenAnywayPicture() {
  return (
    <MacWindow title="Privacy &amp; Security">
      <div className="flex flex-1 flex-col justify-center gap-2 px-3.5 pb-4">
        <p className="text-xs font-semibold">Security</p>
        <div className="flex flex-col gap-3 rounded-lg bg-muted p-3">
          <p className="text-[0.6875rem] leading-snug">
            “Composer” was blocked to protect your Mac.
          </p>
          <div className="self-end">
            <MacButton isTarget>Open Anyway</MacButton>
          </div>
        </div>
      </div>
    </MacWindow>
  );
}

function MacWindow({ title, children }: { title: string; children: ReactNode }) {
  return (
    <MacPanel>
      <div className="relative flex h-8 shrink-0 items-center justify-center text-[0.6875rem] font-semibold">
        <div className="absolute left-3 flex gap-1.5">
          <span className="size-2 rounded-full bg-border" />
          <span className="size-2 rounded-full bg-border" />
          <span className="size-2 rounded-full bg-border" />
        </div>
        {title}
      </div>
      {children}
    </MacPanel>
  );
}

function MacPanel({ className = "", children }: { className?: string; children: ReactNode }) {
  return (
    <div
      aria-hidden
      className={`flex h-44 w-full max-w-64 flex-col rounded-xl border border-border bg-(--surface-floating) shadow-(--shadow-floating) select-none ${className}`}
    >
      {children}
    </div>
  );
}

function FileIcon({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-1 text-[0.6875rem]">
      {children}
      {name}
    </div>
  );
}

/** The pointer is on the button to click. */
function MacButton({ isTarget = false, children }: { isTarget?: boolean; children: ReactNode }) {
  return (
    <div
      className={`relative rounded-full px-2.5 py-1 text-center text-[0.6875rem] font-medium whitespace-nowrap ${isTarget ? "bg-primary text-primary-foreground" : "bg-border text-foreground"}`}
    >
      {children}
      {isTarget && (
        <MousePointer2Icon className="absolute -right-1 -bottom-3 size-5 fill-foreground stroke-(--surface-floating)" />
      )}
    </div>
  );
}

function AppIcon({ className }: { className: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- next/image does nothing for an SVG.
  return <img src={composerIcon.src} alt="" className={className} />;
}
