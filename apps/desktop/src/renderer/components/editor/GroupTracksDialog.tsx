"use client";

import { useId, useState } from "react";
import { Button } from "@composer/ui/components/button";
import { Checkbox } from "@composer/ui/components/checkbox";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@composer/ui/components/dialog";
import { Input } from "@composer/ui/components/input";
import { resolveTrackHeaderAccentColor } from "@/lib/editor/track-accent-color";
import { groupTracks, type Project, type TrackGroup, type TrackId } from "@composer/song";

type GroupChoice = { name: string; trackIds: TrackId[] };

function GroupTracksForm({
  project,
  group,
  onSave,
}: {
  project: Project;
  group: TrackGroup | null;
  onSave: (choice: GroupChoice) => void;
}) {
  const nameId = useId();
  const [name, setName] = useState(group?.name ?? `Group ${project.groups.length + 1}`);
  const [chosen, setChosen] = useState<ReadonlySet<TrackId>>(
    () => new Set(group ? groupTracks(project, group.id).map(({ id }) => id) : []),
  );
  const trackIds = project.tracks.flatMap(({ id }) => (chosen.has(id) ? [id] : []));

  const choose = (trackId: TrackId, isChosen: boolean) => {
    const next = new Set(chosen);
    if (isChosen) next.add(trackId);
    else next.delete(trackId);
    setChosen(next);
  };

  return (
    <form
      className="flex flex-col gap-4 p-5"
      onSubmit={(event) => {
        event.preventDefault();
        onSave({ name, trackIds });
      }}
    >
      <div>
        <DialogTitle>{group ? "Edit group" : "Group tracks"}</DialogTitle>
        <DialogDescription>One fader and one set of effects for all of them.</DialogDescription>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={nameId} className="text-xs font-medium">
          Name
        </label>
        <Input
          id={nameId}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      <fieldset className="editor-group-choices editor-scrollbar">
        <legend className="mb-1.5 text-xs font-medium">Tracks</legend>
        {project.tracks.map((track) => {
          const otherGroup = project.groups.find(
            ({ id }) => id === track.groupId && id !== group?.id,
          );
          return (
            <label key={track.id} style={{ "--track-accent": resolveTrackHeaderAccentColor(track) }}>
              <Checkbox
                checked={chosen.has(track.id)}
                onCheckedChange={(isChosen) => choose(track.id, isChosen)}
              />
              <span className="editor-group-choice-color" aria-hidden />
              <span className="truncate">{track.name}</span>
              {otherGroup ? (
                <span className="editor-detail-meta ml-auto">in {otherGroup.name}</span>
              ) : null}
            </label>
          );
        })}
      </fieldset>
      <div className="flex justify-end gap-2">
        <DialogClose variant="ghost" size="sm">
          Cancel
        </DialogClose>
        <Button type="submit" size="sm" disabled={trackIds.length === 0 || !name.trim()}>
          {group ? "Save" : "Create group"}
        </Button>
      </div>
    </form>
  );
}

/** Chooses the tracks of a new group, or of the one given. */
export function GroupTracksDialog({
  open,
  onOpenChange,
  ...form
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  project: Project;
  /** Null makes a new group. */
  group: TrackGroup | null;
  onSave: (choice: GroupChoice) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop />
      <DialogContent className="w-[min(24rem,calc(100vw-2rem))]">
        {open ? <GroupTracksForm {...form} /> : null}
      </DialogContent>
    </Dialog>
  );
}
