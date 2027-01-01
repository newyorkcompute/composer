import * as React from "react";
import { Button as UiButton } from "@ui-sdk/react/button";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";

import { Badge } from "@composer/ui/components/badge";
import { Input } from "@composer/ui/components/input";
import { ScrollArea } from "@composer/ui/components/scroll-area";
import { SelectField } from "@composer/ui/components/select-field";
import { Slider } from "@composer/ui/components/slider";
import { cn, mergePartClassName } from "@composer/ui/lib/utils";

type EditorChromeButtonProps = Omit<
  React.ComponentProps<typeof UiButton>,
  "className"
> & { className?: string };

const EDITOR_BUTTON_CLASS = {
  "automation-row": "editor-track-automation-row",
  device: "editor-device-button editor-pressable",
  "device-automate": "editor-device-automate editor-pressable",
  "device-power": "editor-device-button editor-device-power editor-pressable",
  "device-reset": "editor-device-button editor-device-reset editor-pressable",
  "group-fold": "editor-group-fold editor-pressable",
  "master-name": "editor-master-volume-label",
  "mixer-clear-solo": "editor-mixer-clear-solo editor-pressable",
  "mixer-device-name": "editor-mixer-device-name",
  "mixer-device-power": "editor-mixer-device-power",
  "mixer-eq": "editor-mixer-eq editor-plot",
  "mixer-name": "editor-mixer-name-button",
  "mixer-peak": "editor-mixer-peak",
  "row-select": "editor-track-select-overlay",
  "section-add": "editor-section-add editor-pressable",
  "step-row-name": "editor-step-row-name editor-pressable",
  "transport-key":
    "editor-transport-readout-key-label text-muted-foreground transition-colors hover:text-foreground",
  "transport-tempo":
    "text-muted-foreground transition-colors hover:text-foreground",
} as const;

/** A button with one of the editor's own looks. Use `Button` for the standard ones. */
function EditorButton({
  editor,
  active = false,
  className,
  ...props
}: EditorChromeButtonProps & {
  editor: keyof typeof EDITOR_BUTTON_CLASS;
  active?: boolean;
}) {
  return (
    <UiButton
      className={cn(EDITOR_BUTTON_CLASS[editor], active && "is-selected", className)}
      {...props}
    />
  );
}

const EDITOR_CHOICE_CLASS = {
  "browser-chip": { group: "editor-browser-chips", choice: "editor-browser-chip" },
  "detail-tab": { group: "editor-detail-tabs", choice: "editor-detail-tab" },
} as const;

/** A few short choices next to each other, of which one is picked. */
function EditorChoices<Value extends string>({
  editor,
  label,
  choices,
  value,
  onValueChange,
  ref,
}: {
  ref?: React.Ref<HTMLDivElement>;
  editor: keyof typeof EDITOR_CHOICE_CLASS;
  label: string;
  choices: readonly { value: Value; label: string; disabledReason?: string | undefined }[];
  value: Value;
  onValueChange: (value: Value) => void;
}) {
  const look = EDITOR_CHOICE_CLASS[editor];
  // A choice that is off takes no focus, so the group says why.
  const reasonsId = React.useId();
  const reasons = choices.flatMap((choice) =>
    choice.disabledReason ? [`${choice.label}: ${choice.disabledReason}.`] : [],
  );
  return (
    <RadioGroup
      ref={ref}
      className={look.group}
      aria-label={label}
      aria-describedby={reasons.length > 0 ? reasonsId : undefined}
      value={value}
      onValueChange={(next) => {
        if (next !== null) onValueChange(next);
      }}
    >
      {choices.map((choice) => (
        <Radio
          key={choice.value}
          value={choice.value}
          disabled={choice.disabledReason !== undefined}
          title={choice.disabledReason}
          className={cn(look.choice, "editor-pressable")}
        >
          {choice.label}
        </Radio>
      ))}
      {reasons.length > 0 && (
        <span id={reasonsId} hidden>
          {reasons.join(" ")}
        </span>
      )}
    </RadioGroup>
  );
}

/** The browser's pages. Each stays, so a search is still there on the way back. */
function BrowserPages<Value extends string>({
  label,
  pages,
  value,
  onValueChange,
}: {
  label: string;
  pages: readonly { value: Value; label: string; content: React.ReactNode }[];
  value: Value;
  onValueChange: (value: Value) => void;
}) {
  return (
    <Tabs className="contents" value={value} onValueChange={(next) => onValueChange(next as Value)}>
      <TabsList className="editor-browser-sources" aria-label={label}>
        {pages.map((page) => (
          <TabsTab
            key={page.value}
            value={page.value}
            className="editor-browser-chip editor-pressable"
          >
            {page.label}
          </TabsTab>
        ))}
      </TabsList>
      {pages.map((page) => (
        <TabsPanel
          key={page.value}
          value={page.value}
          keepMounted
          className="editor-browser-source"
        >
          {page.content}
        </TabsPanel>
      ))}
    </Tabs>
  );
}

const RENAME_INPUT_CLASS = {
  section: "editor-section-rename-input",
  track: "editor-track-rename-input",
} as const;

/** The field that takes the place of a section's or a track's name while it is renamed. */
function RenameInput({
  target,
  className,
  ...props
}: React.ComponentProps<typeof Input> & {
  target: keyof typeof RENAME_INPUT_CLASS;
}) {
  return <Input className={cn(RENAME_INPUT_CLASS[target], className)} {...props} />;
}

const EDITOR_SLIDER_CLASS = {
  clip: "editor-clip-volume-slider",
  master: "editor-master-volume-slider",
  velocity: "editor-velocity-slider",
  volume: "editor-track-volume-slider",
  zoom: "editor-zoom-slider",
} as const;

/** A slider with one of the editor's own looks. Use `Slider` for the standard one. */
function EditorSlider<Value extends number | number[] = number[]>({
  editor,
  className,
  ...props
}: React.ComponentProps<typeof Slider<Value>> & {
  editor: keyof typeof EDITOR_SLIDER_CLASS;
}) {
  return (
    <Slider<Value>
      className={mergePartClassName(EDITOR_SLIDER_CLASS[editor], className)}
      {...props}
    />
  );
}

function TrackInstrumentSelect({ className, ...props }: React.ComponentProps<typeof SelectField>) {
  return <SelectField className={cn("editor-track-instrument-select", className)} {...props} />;
}

function LoopList({ className, ...props }: React.ComponentProps<typeof ScrollArea>) {
  return (
    <ScrollArea
      className={mergePartClassName("editor-loop-browser-list", className)}
      {...props}
    />
  );
}

/** A badge above the chat's message box, for what the message is about. */
function ContextChip({ className, ...props }: React.ComponentProps<typeof Badge>) {
  return <Badge className={cn("editor-composer-chip", className)} {...props} />;
}

/** The look of a row in the track list. */
function trackHeaderClassName({
  selected = false,
  dragging = false,
  inaudible = false,
  grouped = false,
  dropTarget = false,
  density,
}: {
  selected?: boolean;
  dragging?: boolean;
  inaudible?: boolean;
  grouped?: boolean;
  dropTarget?: boolean;
  density?: "compact" | "default" | "spacious";
}) {
  return cn(
    "editor-track-header",
    selected && "is-selected",
    dragging && "is-dragging",
    inaudible && "is-inaudible",
    grouped && "is-grouped",
    dropTarget && "is-drop-target",
    density === "compact" && "is-row-compact",
    density === "spacious" && "is-row-spacious",
  );
}

function TrackMixButton({
  kind,
  className,
  ...props
}: EditorChromeButtonProps & { kind: "mute" | "solo" }) {
  return (
    <UiButton
      className={cn(
        "editor-track-ms-btn editor-pressable",
        kind === "mute" ? "is-mute" : "is-solo",
        className,
      )}
      {...props}
    />
  );
}

function TrackDevicesButton({
  active,
  className,
  ...props
}: EditorChromeButtonProps & { active: boolean }) {
  return (
    <UiButton
      className={cn("editor-track-fx-btn editor-pressable", active && "is-active", className)}
      {...props}
    />
  );
}

function TrackPluginButton({ className, ...props }: EditorChromeButtonProps) {
  return <UiButton className={cn("editor-track-plugin-btn editor-pressable", className)} {...props} />;
}

function TrackVolumeControl({
  dragging = false,
  className,
  ...props
}: React.ComponentProps<"div"> & { dragging?: boolean }) {
  return (
    <div
      className={cn(
        "editor-track-volume-control",
        dragging && "is-dragging",
        className,
      )}
      {...props}
    />
  );
}

function TrackPanControl({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("editor-track-pan-knob", className)} {...props} />;
}

function ClipEdgeHandle({
  zone,
  className,
  ...props
}: React.ComponentProps<"span"> & { zone: "loop" | "trim" }) {
  return (
    <span
      className={cn(
        "editor-clip-edge-handle",
        zone === "loop"
          ? "editor-clip-edge-handle--loop"
          : "editor-clip-edge-handle--trim",
        className,
      )}
      {...props}
    />
  );
}

export {
  BrowserPages,
  EditorChoices,
  ClipEdgeHandle,
  ContextChip,
  EditorButton,
  EditorSlider,
  LoopList,
  RenameInput,
  trackHeaderClassName,
  TrackDevicesButton,
  TrackInstrumentSelect,
  TrackPluginButton,
  TrackMixButton,
  TrackPanControl,
  TrackVolumeControl,
};
