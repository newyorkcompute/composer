import { describe, expect, it } from "vitest";
import { createInitialStore, DEMO_PROJECT, EMPTY_PROJECT, projectReducer } from "@composer/song";
import {
  ProjectStoreSubscriptions,
  contentSnapshotChanged,
  overlayStoreSelection,
  selectionSnapshotChanged,
} from "./project-store-subscription";

describe("project store subscriptions", () => {
  it("detects selection-only changes without content revision bumps", () => {
    const initial = createInitialStore();
    const next = projectReducer(initial, {
      type: "SET_SELECTION",
      selection: {
        ...initial.committed.selection,
        trackIds: ["trk-drums"],
      },
    });

    expect(contentSnapshotChanged(initial, next)).toBe(false);
    expect(selectionSnapshotChanged(initial, next)).toBe(true);
    expect(next.contentRevision).toBe(initial.contentRevision);
  });

  it("detects a new project name, which has no content revision of its own", () => {
    const initial = createInitialStore();
    const next = projectReducer(initial, { type: "RENAME_PROJECT", name: "Night Song" });

    expect(contentSnapshotChanged(initial, next)).toBe(true);
    expect(next.contentRevision).toBe(initial.contentRevision);
  });

  it("detects an opened project that shares its id and name with the blank one", () => {
    const blank = createInitialStore(EMPTY_PROJECT);
    const { id, name } = EMPTY_PROJECT;
    const next = projectReducer(blank, {
      type: "LOAD_PROJECT",
      project: { ...DEMO_PROJECT, id, name },
    });

    expect(contentSnapshotChanged(blank, next)).toBe(true);
  });

  it("detects folding a group, which has no content revision of its own", () => {
    const store = createInitialStore(DEMO_PROJECT);
    const grouped = projectReducer(store, {
      type: "SAVE_TRACK_GROUP",
      group: { id: "group", name: "Group" },
      trackIds: [store.committed.tracks[0]!.id],
    });
    const folded = projectReducer(grouped, {
      type: "SET_GROUP_COLLAPSED",
      groupId: "group",
      collapsed: true,
    });
    expect(folded.contentRevision).toBe(grouped.contentRevision);
    expect(contentSnapshotChanged(grouped, folded)).toBe(true);
  });

  it("notifies only selection listeners for SET_SELECTION", () => {
    const store = createInitialStore();
    const subscriptions = new ProjectStoreSubscriptions(store, false, false);
    let contentNotifications = 0;
    let selectionNotifications = 0;

    subscriptions.subscribeContent(() => {
      contentNotifications += 1;
    });
    subscriptions.subscribeSelection(() => {
      selectionNotifications += 1;
    });

    const next = projectReducer(store, {
      type: "SET_SELECTION",
      selection: {
        ...store.committed.selection,
        clipIds: ["clip-drums-drop1"],
      },
    });
    subscriptions.update(store, next, false, false);

    expect(contentNotifications).toBe(0);
    expect(selectionNotifications).toBe(1);
    expect(subscriptions.getContentSnapshot().version).toBe(0);
    expect(subscriptions.getSelectionSnapshot().version).toBe(1);
  });

  it("syncFromReact tracks the previous store and updates snapshots", () => {
    const store = createInitialStore();
    const subscriptions = new ProjectStoreSubscriptions(store, false, false);
    let selectionNotifications = 0;
    subscriptions.subscribeSelection(() => {
      selectionNotifications += 1;
    });

    const next = projectReducer(store, {
      type: "SET_SELECTION",
      selection: {
        ...store.committed.selection,
        clipIds: ["clip-drums-drop1"],
      },
    });
    subscriptions.syncFromReact(next, false, false);
    expect(selectionNotifications).toBe(0);

    subscriptions.flushNotifications();
    subscriptions.syncFromReact(next, false, false);
    subscriptions.flushNotifications();

    expect(selectionNotifications).toBe(1);
    expect(subscriptions.getSelectionSnapshot().selection.clipIds).toEqual([
      "clip-drums-drop1",
    ]);
  });

  it("notifies content listeners for content edits without selection changes", () => {
    const store = createInitialStore();
    const subscriptions = new ProjectStoreSubscriptions(store, false, false);
    let contentNotifications = 0;
    let selectionNotifications = 0;

    subscriptions.subscribeContent(() => {
      contentNotifications += 1;
    });
    subscriptions.subscribeSelection(() => {
      selectionNotifications += 1;
    });

    const next = projectReducer(store, {
      type: "SET_TRACK_MUTE",
      trackId: "trk-drums",
      mute: true,
    });
    subscriptions.update(store, next, true, false);

    expect(contentNotifications).toBe(1);
    expect(selectionNotifications).toBe(0);
    expect(subscriptions.getContentSnapshot().version).toBe(1);
    expect(subscriptions.getSelectionSnapshot().version).toBe(0);
  });

  it("overlays latest selection onto a stale content snapshot store", () => {
    const initial = createInitialStore();
    const next = projectReducer(initial, {
      type: "SET_SELECTION",
      selection: {
        ...initial.committed.selection,
        trackIds: ["trk-drums"],
      },
    });
    const subscriptions = new ProjectStoreSubscriptions(initial, false, false);
    subscriptions.update(initial, next, false, false);

    const content = subscriptions.getContentSnapshot();
    const selection = subscriptions.getSelectionSnapshot();

    expect(content.store.committed.selection).not.toBe(selection.selection);
    expect(content.store.committed.selection.trackIds).not.toEqual(
      selection.selection.trackIds,
    );

    const overlaid = overlayStoreSelection(content.store, selection.selection);
    expect(overlaid.committed.selection).toBe(selection.selection);
    expect(overlaid.committed.selection.trackIds).toEqual(["trk-drums"]);
  });

  it("returns the same store reference when selection already matches", () => {
    const store = createInitialStore();
    expect(overlayStoreSelection(store, store.committed.selection)).toBe(store);
  });

  it("notifies both listeners when content edits also change selection", () => {
    const store = createInitialStore();
    const subscriptions = new ProjectStoreSubscriptions(store, false, false);
    let contentNotifications = 0;
    let selectionNotifications = 0;

    subscriptions.subscribeContent(() => {
      contentNotifications += 1;
    });
    subscriptions.subscribeSelection(() => {
      selectionNotifications += 1;
    });

    const next = projectReducer(store, {
      type: "REMOVE_TRACKS",
      trackIds: [store.committed.tracks[0]?.id ?? "missing"],
    });
    subscriptions.update(store, next, false, false);

    expect(contentNotifications).toBe(1);
    expect(selectionNotifications).toBe(1);
  });
});
